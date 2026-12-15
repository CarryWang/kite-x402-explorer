import assert from 'node:assert/strict';
import dns from 'node:dns/promises';
import { EventEmitter } from 'node:events';
import { Server } from 'node:http';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import { Readable } from 'node:stream';
import { FACILITATOR_URL } from '../../server/config.js';
import { INITIAL_SERVICES } from '../../src/services/sample-services.js';
import { KITE_CHAINS } from '../../src/types/kite.js';

const [missingDns, malformed] = INITIAL_SERVICES;
const missingHost = new URL(missingDns.base_url!).hostname;
const healthUrl = new URL('/healthz', malformed.base_url!);
const facilitatorUrl = new URL(FACILITATOR_URL + '/supported');
const permittedHosts = new Set([healthUrl.hostname, facilitatorUrl.hostname]);
let healthRequests = 0;

// The registry waits on its real per-request deadline.
globalThis.fetch = async (input, options) => {
  const expected = 'https://api.github.com/repos/gokite-ai/kite-x402-services/git/trees/' +
    process.env.REGISTRY_COMMIT + '?recursive=1';
  assert.equal(String(input), expected);
  const signal = options?.signal;
  assert.ok(signal);
  signal.throwIfAborted();
  return new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
};

// Replace DNS and the HTTPS transport in this child process only.
Object.defineProperty(dns, 'lookup', {
  value: async (hostname: string) => {
    if (hostname === missingHost) {
      throw Object.assign(new Error('Fixture DNS lookup failed'), { code: 'ENOTFOUND' });
    }
    assert.ok(permittedHosts.has(hostname), `Unexpected DNS lookup for ${hostname}`);
    return [{ address: '93.184.216.34', family: 4 }];
  },
});
Object.defineProperty(https, 'request', {
  value: (url: URL, options: https.RequestOptions, respond: (response: Readable) => void) => {
    assert.equal(options.method, 'GET');
    let body: string;
    if (url.href === healthUrl.href) {
      const asset = KITE_CHAINS[malformed.network].assetAddress;
      body = ++healthRequests === 1 ? '{' : JSON.stringify({ network: malformed.network, asset });
    } else {
      assert.equal(url.href, facilitatorUrl.href);
      body = JSON.stringify({ kinds: [{ scheme: 'exact', network: malformed.network, x402Version: 2 }] });
    }
    const request = new EventEmitter();
    return Object.assign(request, {
      end() {
        const response = Readable.from([Buffer.from(body)]);
        respond(Object.assign(response, { statusCode: 200, headers: { 'content-type': 'application/json' } }));
      },
      destroy() {},
    });
  },
});
syncBuiltinESMExports();

// Bind the production entry point to an ephemeral loopback port.
const listen = Server.prototype.listen;
Server.prototype.listen = function (this: Server, port: number, callback: () => void) {
  return listen.call(this, { port, host: '127.0.0.1' }, () => {
    const address = this.address();
    assert.ok(address && typeof address !== 'string');
    process.send?.(address.port);
    callback();
  });
} as typeof listen;
