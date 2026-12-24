import assert from 'node:assert/strict';
import { once } from 'node:events';
import { resolve } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

// Run inside the network-isolated production image. Only registry reads and the clock
// are simulated. The HTTP requests below exercise the packaged server and its cache.
test('Official directory serves a pinned snapshot through failure and recovery', async t => {
  assert.equal(process.env.NODE_ENV, 'production');
  const commit = 'a'.repeat(40);
  const repo = 'gokite-ai/kite-x402-services';
  const manifest = {
    schema: 1, name: 'fixture-data', display_name: 'Offline fixture',
    description: 'Synthetic service for the isolated Official smoke check.',
    maintainer: { github: 'fixture' }, status: 'testnet', network: 'eip155:2368',
    base_url: 'https://fixture.example', pay_to: '0x' + '1'.repeat(40),
    upstream: { name: 'Fixture', url: 'https://upstream.example' },
    endpoints: [{ method: 'GET', path: '/v1/data', summary: 'Read fixture data', price_usd: '0.001', example_request: {} }],
    categories: ['data'],
  };
  const manifestPath = 'services/' + manifest.name + '/service.yaml';
  const treeUrl = 'https://api.github.com/repos/' + repo + '/git/trees/' + commit + '?recursive=1';
  const rawUrl = 'https://raw.githubusercontent.com/' + repo + '/' + commit + '/' + manifestPath;
  const requests = [];
  let failManifest = true;
  const localFetch = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const url = String(input);
    requests.push(url);
    assert.equal(options?.redirect, 'error');
    if (url === treeUrl) return Response.json({truncated: false, tree: [{type: 'blob', path: manifestPath}]});
    assert.equal(url, rawUrl);
    return failManifest ? new Response('Offline fixture failure', {status: 503}) : Response.json(manifest);
  });

  Object.assign(process.env, {
    PORT: '0', REGISTRY_SOURCE: 'official', REGISTRY_COMMIT: commit, OFFICIAL_PROBE_ALLOWED_ORIGINS: '',
  });
  const { server } = await import(pathToFileURL(resolve('server/index.ts')).href);
  t.after(() => new Promise(resolve => server.close(resolve)));
  if (!server.listening) await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const request = path => localFetch(origin + path, {redirect: 'error', signal: AbortSignal.timeout(3000)});
  const get = async (path, status) => {
    const response = await request(path);
    const body = await response.json();
    assert.equal(response.status, status, path + ' ' + JSON.stringify(body));
    assert.equal(response.headers.get('cache-control'), 'no-store');
    return body;
  };
  const ready = async expected => {
    assert.deepEqual(await get('/api/ready', expected ? 200 : 503), {
      status: expected ? 'ready' : 'not_ready', registrySource: 'official',
    });
  };

  let now = Date.now();
  t.mock.method(Date, 'now', () => now);
  // Without a previous snapshot the API must stay empty and unavailable.
  const cold = await get('/api/services', 503);
  assert.equal(cold.registry.source, 'official');
  assert.equal(cold.registry.commit, null);
  assert.equal(cold.registry.stale, true);
  assert.deepEqual(cold.services, []);
  await ready(false);
  assert.deepEqual(requests.splice(0), [treeUrl, rawUrl]);

  failManifest = false;
  now += 30_000;
  const first = await get('/api/services', 200);
  assert.deepEqual(first, {
    count: 1, services: [manifest],
    registry: {
      source: 'official', commit, fetchedAt: new Date(now).toISOString(), stale: false, errors: [],
      sources: [{name: manifest.name, url: rawUrl}],
    },
  });
  await ready(true);
  const probe = await get('/api/probe/' + manifest.name, 503);
  assert.equal(probe.kind, 'unavailable');
  assert.equal(probe.reason, 'official_disabled');
  const simulator = await request('/api/mock-x402/' + manifest.name);
  assert.equal(simulator.status, 409);
  assert.equal(simulator.headers.get('payment-required'), null);
  assert.match((await simulator.json()).error, /simulator is disabled/);

  // An unavailable manifest must keep the entire last successful snapshot.
  failManifest = true;
  now += 299_999;
  assert.deepEqual(await get('/api/services', 200), first);
  assert.deepEqual(requests.splice(0), [treeUrl, rawUrl]);
  now++;
  const stale = await get('/api/services', 200);
  assert.deepEqual(stale, {
    ...first, registry: {...first.registry, stale: true, error: 'Official registry returned HTTP 503'},
  });
  await ready(false);
  assert.equal((await get('/api/health', 200)).status, 'online');

  // A pinned commit has identical content on retry. Require a new fetch and timestamp.
  failManifest = false;
  now += 29_999;
  assert.deepEqual(await get('/api/services', 200), stale);
  assert.deepEqual(requests.splice(0), [treeUrl, rawUrl]);
  now++;
  assert.deepEqual(await get('/api/services', 200), {
    ...first, registry: {...first.registry, fetchedAt: new Date(now).toISOString()},
  });
  await ready(true);
  assert.deepEqual(requests, [treeUrl, rawUrl]);
});
