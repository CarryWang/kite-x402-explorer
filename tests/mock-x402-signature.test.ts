import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { MAX_PAYMENT_SIGNATURE_BYTES } from '../server/outbound.js';
import { INITIAL_SERVICES } from '../src/services/sample-services.js';

async function startServer(t: TestContext) {
  const child = fork(fileURLToPath(new URL('../server/index.ts', import.meta.url)), [], {
    execArgv: [
      '--max-http-header-size=32768',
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
  return (path: string, init?: RequestInit) =>
    fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(3000), ...init });
}

test('/api/mock-x402 sets no-store, rejects whitespace-only signatures with 402, and rejects oversized signatures with 400', async (t) => {
  const request = await startServer(t);
  const service = INITIAL_SERVICES[0];
  const endpoint = service.endpoints[0];
  const path = `/api/mock-x402/${service.name}${endpoint.path}`;

  const health = await request(`/api/mock-x402/${service.name}/healthz`);
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('cache-control'), 'no-store');

  const blankSig = await request(path, {
    method: endpoint.method,
    headers: { 'PAYMENT-SIGNATURE': '   \t  ' },
  });
  assert.equal(blankSig.status, 402);
  assert.equal(blankSig.headers.get('cache-control'), 'no-store');
  assert.ok(blankSig.headers.get('payment-required'));

  const atLimit = await request(path, {
    method: endpoint.method,
    headers: { 'PAYMENT-SIGNATURE': 'x'.repeat(MAX_PAYMENT_SIGNATURE_BYTES) },
  });
  assert.equal(atLimit.status, 200);
  assert.equal(atLimit.headers.get('cache-control'), 'no-store');

  const oversized = await request(path, {
    method: endpoint.method,
    headers: { 'PAYMENT-SIGNATURE': 'x'.repeat(MAX_PAYMENT_SIGNATURE_BYTES + 1) },
  });
  assert.equal(oversized.status, 400);
  assert.equal(oversized.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await oversized.json(), { error: 'Invalid payment signature header' });

  const valid = await request(path, {
    method: endpoint.method,
    headers: { 'PAYMENT-SIGNATURE': 'demo-sandbox-signature' },
  });
  assert.equal(valid.status, 200);
  assert.equal(valid.headers.get('cache-control'), 'no-store');
  const payload = await valid.json();
  assert.equal(payload.success, true);
  assert.equal(payload.settlement.simulated, true);
  assert.equal(payload.settlement.settledOnChain, false);
});
