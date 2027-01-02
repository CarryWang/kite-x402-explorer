import type { ServiceManifest, ServiceStatus } from '../types/service.js';

// URL parsing alone normalizes empty delimiters and backslashes.
const BASE_URL_PATTERN = /^https:\/\/[^/\\\s?#@]+$/;

/** The registry schema requires base_url for testnet and live services. */
export function baseUrlRequired(status: ServiceStatus): boolean {
  return status !== 'draft';
}

// Names that only resolve on the author's own machine or network.
const LOCAL_NAME = /(?:^|\.)(?:localhost|local|internal|home\.arpa)$/;

// Not reachable from the public internet; the same ranges the explorer's own
// probe refuses (server/outbound.ts). 192.88.99.0/24 is the deprecated 6to4
// relay anycast prefix, not a public destination.
const NON_PUBLIC_V4: [number, number][] = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.168.0.0', 16], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 3],
].map(([ip, bits]) => [ipv4(ip as string)!, bits as number]);

function ipv4(host: string): number | null {
  const parts = host.split('.');
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)) return null;
  return parts.reduce((n, p) => n * 256 + Number(p), 0);
}

/**
 * First eight 16-bit groups of a bracketed IPv6 host as URL writes it: compressed,
 * lower case, dotted-quad tail already rewritten to hex. Enough to classify every
 * special-purpose prefix by its leading bits.
 */
function ipv6PrefixGroups(host: string): number[] | null {
  if (!host.startsWith('[')) return null;
  const [head, tail, ...extra] = host.slice(1, -1).split('::');
  if (extra.length > 0) return null;
  const parse = (text: string) => (text === '' ? [] : text.split(':'))
    .map((group) => /^[0-9a-f]{1,4}$/.test(group) ? parseInt(group, 16) : NaN);
  const left = parse(head);
  const right = tail === undefined ? [] : parse(tail);
  const groups = left.concat(right);
  const missing = 8 - groups.length;
  if (groups.some(Number.isNaN) || (tail !== undefined && missing < 1) || (tail === undefined && missing !== 0)) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

/**
 * Kite Passport fetches base_url + path from its own servers (registry
 * CONTRIBUTING.md), so a host that only exists on the author's machine or
 * network can never be called.
 */
function isPublicHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (LOCAL_NAME.test(host)) return false;
  const v4 = ipv4(host);
  if (v4 !== null) return !NON_PUBLIC_V4.some(([net, bits]) => Math.floor(v4 / 2 ** (32 - bits)) === Math.floor(net / 2 ** (32 - bits)));
  const v6 = ipv6PrefixGroups(host);
  if (v6 !== null) {
    // Only global unicast 2000::/3 is public, and only outside the IPv6 ranges the
    // explorer's own probe refuses (server/outbound.ts): IETF protocol assignments
    // such as Teredo (2001::/23), documentation (2001:db8::/32) and 6to4 (2002::/16).
    const first = v6[0];
    const reserved = (first === 0x2001 && v6[1] < 0x0200) || (first === 0x2001 && v6[1] === 0x0db8) ||
      (first === 0x2002) || (first === 0x3fff && v6[1] < 0x1000);
    return (first & 0xe000) === 0x2000 && !reserved;
  }
  // A single-label name (https://intranet) only resolves through the
  // author's own search domains or intranet DNS, never from the internet.
  return host.includes('.');
}

/** Returns why the text is not a valid base_url, or null when it is valid or empty. */
export function baseUrlProblem(text: string): string | null {
  if (text === '') return null;
  if (!BASE_URL_PATTERN.test(text) || !URL.canParse(text)) {
    return 'Use the https origin only, such as https://api.example.com (no credentials, path, trailing slash, query or fragment)';
  }
  const url = new URL(text);
  // Port 0 is reserved: URL parsing accepts it, but no server can listen there.
  if (url.port === '0') {
    return 'Use the https origin only, such as https://api.example.com (no credentials, path, trailing slash, query or fragment, and a port a server can listen on)';
  }
  if (!isPublicHost(url.hostname)) {
    return 'Use a public host: Kite Passport calls base_url from its own servers, so localhost, private network and reserved addresses cannot be reached';
  }
  return null;
}

/** Sets base_url from the field text; an empty field removes the key instead of writing "". */
export function withBaseUrl(manifest: ServiceManifest, text: string): ServiceManifest {
  const { base_url: _previous, ...rest } = manifest;
  return text === '' ? rest : { ...rest, base_url: text };
}
