import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Request, Response } from 'express';
import { apiContentPolicy, browserSecurityHeaders } from '../server/browser-security.js';
import { KITE_TESTNET } from '../src/types/kite.js';

function createMockResponse() {
  const headers = new Map<string, string>();
  const response = {
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
      return response;
    },
  } as unknown as Response;
  return { headers, response };
}

async function startServer(t: TestContext) {
  const child = fork(fileURLToPath(new URL('../server/index.ts', import.meta.url)), [], {
    execArgv: [
      '--import', 'tsx',
      '--import', new URL('./fixtures/production-degraded.ts', import.meta.url).href,
    ],
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: '0',
      REGISTRY_SOURCE: 'demo',
    },
    silent: true,
  });
  let stderr = '';
  child.stderr?.setEncoding('utf8').on('data', (chunk: string) => { stderr += chunk; });
  const exited = once(child, 'exit');
  t.after(async () => {
    child.kill();
    await exited;
  });
  const [port] = await Promise.race([
    once(child, 'message', { signal: AbortSignal.timeout(5000) }),
    exited.then(([code, signal]) => {
      throw new Error(`Server stopped (code ${code}, signal ${signal})\n${stderr}`);
    }),
  ]);
  assert.ok(Number.isInteger(port) && port > 0);
  return (path: string) => fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(3000) });
}

test('browserSecurityHeaders sets document CSP scoped to Kite testnet origins and hardening headers', () => {
  const { headers, response } = createMockResponse();
  let nextCalled = false;

  browserSecurityHeaders({} as Request, response, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(headers.get('x-content-type-options'), 'nosniff');
  assert.equal(headers.get('x-frame-options'), 'DENY');
  assert.equal(headers.get('referrer-policy'), 'no-referrer');
  assert.equal(headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');

  const csp = headers.get('content-security-policy') ?? '';
  assert.match(csp, /\bdefault-src 'none'/);
  assert.match(csp, /\bobject-src 'none'/);
  assert.match(csp, /\bbase-uri 'none'/);
  assert.match(csp, /\bframe-ancestors 'none'/);
  assert.match(csp, /\bform-action 'self'/);

  const expectedConnect = `connect-src 'self' ${new URL(KITE_TESTNET.rpcUrl).origin} ${new URL(KITE_TESTNET.facilitatorUrl).origin}`;
  assert.ok(csp.includes(expectedConnect), `expected CSP to include "${expectedConnect}", got "${csp}"`);
});

test('apiContentPolicy enforces sandboxed CSP on API routes', () => {
  const { headers, response } = createMockResponse();
  let nextCalled = false;

  apiContentPolicy({} as Request, response, () => {
    nextCalled = true;
  });

  assert.equal(nextCalled, true);
  assert.equal(
    headers.get('content-security-policy'),
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; sandbox",
  );
});

test('live API endpoints apply hardening headers, sandboxed API CSP, and omit x-powered-by', async (t) => {
  const request = await startServer(t);
  const response = await request('/api/health');

  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-powered-by'), null);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(response.headers.get('x-frame-options'), 'DENY');
  assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  assert.equal(response.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()');
  assert.equal(
    response.headers.get('content-security-policy'),
    "default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; sandbox",
  );
});
