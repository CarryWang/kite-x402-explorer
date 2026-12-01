import assert from 'node:assert/strict';
import test from 'node:test';
import {OfficialRegistry} from '../server/official-registry.ts';
import {INITIAL_SERVICES} from '../src/services/sample-services.ts';

const sha = 'b'.repeat(40);

// The official scripts/validate.mjs reads only services/<dir>/service.yaml.
// Anything deeper belongs to the service's own source tree (Kubernetes
// manifests, fixtures) and passes the official CI untouched.
function registryWith(extraPaths: string[]) {
  const fetched: string[] = [];
  const fetcher = (async (url: unknown) => {
    const href = String(url);
    if (href.endsWith('/git/ref/heads/main')) return Response.json({object: {type: 'commit', sha}});
    if (href.includes('/git/trees/')) {
      return Response.json({truncated: false, tree: [
        {type: 'tree', path: 'services/open-meteo-weather', mode: '040000'},
        {type: 'blob', path: 'services/open-meteo-weather/README.md', mode: '100644'},
        {type: 'blob', path: 'services/open-meteo-weather/service.yaml', mode: '100644', size: 2048},
        ...extraPaths.map((path) => ({type: 'blob', path, mode: '100644', size: 512})),
      ]});
    }
    fetched.push(href);
    if (href.endsWith('/services/open-meteo-weather/service.yaml')) return new Response(JSON.stringify(INITIAL_SERVICES[0]));
    return new Response('apiVersion: v1\nkind: Service\n');
  }) as typeof fetch;
  return {registry: new OfficialRegistry({fetcher}), fetched};
}

test('a service.yaml nested inside a service directory does not break the official sync', async () => {
  const {registry, fetched} = registryWith([
    'services/open-meteo-weather/k8s/service.yaml',
    'services/open-meteo-weather/deploy/helm/templates/service.yaml',
  ]);
  const snapshot = await registry.get();

  assert.equal(snapshot.registry.stale, false);
  assert.equal(snapshot.registry.error, undefined);
  assert.equal(snapshot.registry.commit, sha);
  assert.deepEqual(snapshot.services.map((service) => service.name), ['open-meteo-weather']);
  assert.deepEqual(snapshot.registry.errors, []);
  // Nested files are not manifests, so they are neither downloaded nor reported.
  assert.deepEqual(fetched.map((url) => url.split('/' + sha + '/')[1]), ['services/open-meteo-weather/service.yaml']);
});

test('nested service.yaml files do not count toward the manifest limit', async () => {
  const nested = Array.from({length: 250}, (_, index) => `services/open-meteo-weather/fixtures/${index}/service.yaml`);
  const {registry} = registryWith(nested);
  const snapshot = await registry.get();
  assert.equal(snapshot.registry.error, undefined);
  assert.equal(snapshot.services.length, 1);
});

test('a malformed top-level manifest path is still rejected', async () => {
  const {registry} = registryWith(['services/Bad_Name/service.yaml']);
  const snapshot = await registry.get();
  assert.equal(snapshot.registry.stale, true);
  assert.equal(snapshot.registry.error, 'Invalid official registry manifest path');
  assert.deepEqual(snapshot.services, []);
});
