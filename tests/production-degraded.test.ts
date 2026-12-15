import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { INITIAL_SERVICES } from '../src/services/sample-services.js';

async function startProductionServer(t: TestContext, registrySource: 'demo' | 'official') {
  const child = fork(fileURLToPath(new URL('../server/index.ts', import.meta.url)), [], {
    execArgv: [
      '--import', 'tsx',
      '--import', new URL('./fixtures/production-degraded.ts', import.meta.url).href,
    ],
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: '0',
      REGISTRY_SOURCE: registrySource,
      REGISTRY_COMMIT: 'a'.repeat(40),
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
      throw new Error(`Production server stopped (code ${code}, signal ${signal})\n${stderr}`);
    }),
  ]);
  assert.ok(Number.isInteger(port) && port > 0);
  return (path: string, timeout = 2000) =>
    fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(timeout) });
}

test('production registry timeout preserves liveness and rejects official readiness', async (t) => {
  const request = await startProductionServer(t, 'official');
  const readiness = await request('/api/ready');
  assert.equal(readiness.status, 503);
  assert.deepEqual(await readiness.json(), { status: 'not_ready', registrySource: 'official' });
  assert.equal((await request('/api/health')).status, 200);

  const catalog = await request('/api/services', 10_000);
  assert.equal(catalog.status, 503);
  const { services, registry } = await catalog.json();
  assert.deepEqual(services, []);
  assert.equal(registry.source, 'official');
  assert.equal(registry.commit, null);
  assert.equal(registry.stale, true);
  assert.match(registry.error, /timeout/i);
  assert.equal((await request('/api/ready')).status, 503);
  assert.equal((await request('/api/health')).status, 200);
});

test('production rejects DNS and malformed probe responses and accepts valid evidence afterward', async (t) => {
  const request = await startProductionServer(t, 'demo');
  const [missingDns, malformed] = INITIAL_SERVICES;
  const target = new URL('/healthz', missingDns.base_url!);

  const proxy = await request('/api/proxy?' + new URLSearchParams({ url: target.href }));
  assert.equal(proxy.status, 502);
  assert.match((await proxy.json()).details, /Fixture DNS lookup failed/);

  for (const service of [missingDns, malformed]) {
    const response = await request('/api/probe/' + encodeURIComponent(service.name));
    assert.equal(response.status, 502);
    const result = await response.json();
    assert.equal(result.serviceName, service.name);
    assert.equal(result.kind, 'unavailable');
    assert.equal(result.source, 'none');
    assert.equal(result.reason, 'upstream_error');
  }

  const response = await request('/api/probe/' + encodeURIComponent(malformed.name));
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.kind, 'observed');
  assert.equal(result.networkMatched, true);
  assert.equal(result.assetMatched, true);
  assert.equal(result.facilitatorReachable, true);
});
