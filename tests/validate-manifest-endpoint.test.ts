import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { INITIAL_SERVICES } from '../src/services/sample-services.js';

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
  return (path: string, init?: RequestInit) =>
    fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(3000), ...init });
}

test('POST /api/validate-manifest validates valid and invalid YAML with no-store header', async (t) => {
  const request = await startServer(t);
  const validYaml = yaml.dump(INITIAL_SERVICES[0]);

  const ok = await request('/api/validate-manifest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ yaml: validYaml }),
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  const okBody = await ok.json();
  assert.equal(okBody.success, true);
  assert.equal(okBody.validation.valid, true);
  assert.equal(okBody.manifest.name, INITIAL_SERVICES[0].name);

  const invalid = await request('/api/validate-manifest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ yaml: 'name: 123\n' }),
  });
  assert.equal(invalid.status, 200);
  assert.equal(invalid.headers.get('cache-control'), 'no-store');
  const invalidBody = await invalid.json();
  assert.equal(invalidBody.success, false);
  assert.equal(invalidBody.validation.valid, false);
});

test('POST /api/validate-manifest rejects missing, non-object, and non-string yaml bodies with 400 JSON', async (t) => {
  const request = await startServer(t);

  const cases: Array<{ name: string; headers?: Record<string, string>; body?: string }> = [
    { name: 'missing Content-Type and body' },
    { name: 'plain text body', headers: { 'Content-Type': 'text/plain' }, body: 'yaml: hello' },
    { name: 'JSON array body', headers: { 'Content-Type': 'application/json' }, body: '[]' },
    { name: 'missing yaml property', headers: { 'Content-Type': 'application/json' }, body: '{}' },
    { name: 'non-string yaml property', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ yaml: 42 }) },
    { name: 'empty yaml string', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ yaml: '' }) },
  ];

  for (const item of cases) {
    const response = await request('/api/validate-manifest', {
      method: 'POST',
      headers: item.headers,
      body: item.body,
    });
    assert.equal(response.status, 400, `expected 400 for ${item.name}`);
    assert.equal(response.headers.get('cache-control'), 'no-store', `expected no-store for ${item.name}`);
    assert.deepEqual(await response.json(), {
      valid: false,
      error: 'Missing "yaml" field in request body',
    }, `unexpected payload for ${item.name}`);
  }
});

test('malformed JSON request bodies return structured 400 JSON instead of HTML', async (t) => {
  const request = await startServer(t);

  const response = await request('/api/validate-manifest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"yaml":',
  });
  assert.equal(response.status, 400);
  assert.match(response.headers.get('content-type') ?? '', /application\/json/i);
  assert.deepEqual(await response.json(), { error: 'Invalid JSON request body' });
});
