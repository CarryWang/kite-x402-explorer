import { lookup } from 'node:dns/promises';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import { OUTBOUND_TIMEOUT_MS } from '../src/services/probe-timeouts.js';

export const MAX_REQUEST_BODY_BYTES = 64 * 1024;
export const MAX_PAYMENT_SIGNATURE_BYTES = 16 * 1024;
const permittedMethods = new Set(['GET', 'HEAD', 'POST']);
const permittedHeaders = new Set(['accept', 'content-type', 'payment-signature']);

const blocked = new BlockList();
// 192.88.99.0/24 is the deprecated 6to4 relay anycast prefix, not a public destination.
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10],
  ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3]] as const) blocked.addSubnet(ip, bits, 'ipv4');
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
// Routable-looking IPv6 ranges that embed or relay non-public IPv4 destinations:
// 2001::/23 (IETF protocol assignments, including Teredo), 2001:db8::/32 (documentation),
// 2002::/16 (6to4) and 3fff::/20 (documentation).
for (const [ip, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]] as const) {
  blocked.addSubnet(ip, bits, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  return family === 4 ? !blocked.check(address, 'ipv4')
    : family === 6 && globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
}

export function validateTarget(raw: string, allowedOrigins: string[]): URL {
  const url = new URL(raw);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash ||
      !allowedOrigins.includes(url.origin)) throw new Error('Target is not an allowed HTTPS service');
  return url;
}

export interface OutboundResponse { status: number; headers: Record<string, string>; body: Buffer }
export interface OutboundOptions {
  allowedOrigins: string[];
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
  maxBytes?: number;
  resolve?: typeof lookup;
  request?: typeof https.request;
}

/** One deadline covers DNS, headers and body. DNS results are pinned to the socket. */
export async function requestPublic(raw: string, options: OutboundOptions): Promise<OutboundResponse> {
  const method = options.method ?? 'GET';
  if (!permittedMethods.has(method)) throw new Error('Outbound method is not permitted');
  // DNS 是异步边界；发送时只能使用已验证的正文与请求头快照。
  const body = options.body;
  if (body !== undefined && method !== 'POST') throw new Error('Outbound body requires POST');
  if (Buffer.byteLength(body ?? '', 'utf8') > MAX_REQUEST_BODY_BYTES) {
    throw new Error('Outbound request body too large');
  }
  const headers = {...(options.headers ?? {Accept: 'application/json'})};
  const seenHeaders = new Set<string>();
  for (const [name, value] of Object.entries(headers)) {
    const key = name.toLowerCase();
    if (!permittedHeaders.has(key) || seenHeaders.has(key) || typeof value !== 'string' ||
        /[\r\n\0]/.test(value) ||
        (key === 'content-type' && value.toLowerCase() !== 'application/json') ||
        Buffer.byteLength(value, 'utf8') > (key === 'payment-signature' ? MAX_PAYMENT_SIGNATURE_BYTES : 256)) {
      throw new Error('Outbound request header is not permitted');
    }
    seenHeaders.add(key);
  }
  const url = validateTarget(raw, options.allowedOrigins);
  const maxBytes = options.maxBytes ?? 1024 * 1024;
  return new Promise((resolve, reject) => {
    let request: ReturnType<typeof https.request> | undefined;
    let finished = false;
    const fail = (error: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      request?.destroy();
      reject(error);
    };
    const timer = setTimeout(() => fail(new Error('Outbound request timed out')), options.timeoutMs ?? OUTBOUND_TIMEOUT_MS);
    const resolver = options.resolve ?? lookup;
    void resolver(url.hostname, {all: true}).then((addresses) => {
      if (finished) return;
      if (!addresses.length || addresses.some(({address}) => !isPublicAddress(address))) {
        fail(new Error('Target must resolve only to public addresses')); return;
      }
      request = (options.request ?? https.request)(url, {
        method, headers,
        lookup: (_host, settings, callback) => {
          if (settings.all) callback(null, addresses);
          else callback(null, addresses[0].address, addresses[0].family);
        },
      }, (response) => {
        const status = response.statusCode ?? 502;
        if (status >= 300 && status < 400) {
          response.destroy(); fail(new Error('Upstream redirects are not permitted')); return;
        }
        const chunks: Buffer[] = [];
        let size = 0;
        response.on('data', (chunk: Buffer) => {
          if (finished) return;
          size += chunk.length;
          if (size > maxBytes) { response.destroy(); fail(new Error('Upstream response too large')); }
          else chunks.push(Buffer.from(chunk));
        });
        response.on('error', fail);
        response.on('aborted', () => fail(new Error('Upstream response incomplete')));
        response.on('end', () => {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          const headers: Record<string,string> = {};
          for (const name of ['content-type', 'payment-required', 'payment-response']) {
            const value = response.headers[name];
            if (typeof value === 'string') headers[name] = value;
          }
          resolve({status, headers, body: Buffer.concat(chunks)});
        });
      });
      request.on('error', fail);
      if (body) request.write(body);
      request.end();
    }).catch(fail);
  });
}
