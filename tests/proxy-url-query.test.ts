import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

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

test('GET /api/proxy rejects missing, empty, whitespace, duplicate, and nested ?url parameters with 400', async (t) => {
  const request = await startServer(t);

  const missing = await request('/api/proxy');
  assert.equal(missing.status, 400);
  assert.equal(missing.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await missing.json(), { error: 'Missing ?url query parameter' });

  const invalidCases = [
    { name: 'empty url', path: '/api/proxy?url=' },
    { name: 'whitespace url', path: '/api/proxy?url=%20%20' },
    {
      name: 'duplicate url parameters',
      path: '/api/proxy?url=https://a.example/one&url=https://b.example/two',
    },
    { name: 'nested query object', path: '/api/proxy?url[href]=https://a.example/one' },
  ];

  for (const item of invalidCases) {
    const response = await request(item.path);
    assert.equal(response.status, 400, `expected 400 for ${item.name}`);
    assert.equal(response.headers.get('cache-control'), 'no-store', `expected no-store for ${item.name}`);
    assert.deepEqual(await response.json(), { error: 'Invalid ?url query parameter' }, `unexpected body for ${item.name}`);
  }
});
