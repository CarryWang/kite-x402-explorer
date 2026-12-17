import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {createHealthRefreshController} from '../src/services/health-prober.ts';
import {INITIAL_SERVICES} from '../src/services/sample-services.ts';
import type {ServiceHealthStatus} from '../src/types/health.ts';
import type {ServiceManifest} from '../src/types/service.ts';

const services = INITIAL_SERVICES.slice(0, 2);
const cacheKey = 'kite_x402_health_cache_v1';

function setup(t: TestContext, blockedStorage = false) {
  let state: Record<string, ServiceHealthStatus> = {};
  let probing = false;
  let publishes = 0;
  let cache: string | undefined;
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', {configurable:true, value:{
    setItem(key: string, value: string) {
      assert.equal(key, cacheKey);
      if (blockedStorage) throw new Error('Storage denied');
      cache = value;
    },
  }});
  const pending: Array<{name: string; resolve: (response: Response) => void}> = [];
  t.mock.method(globalThis, 'fetch', (input: RequestInfo | URL) => new Promise<Response>(resolve => {
    const name = decodeURIComponent(String(input).split('/').pop()!);
    pending.push({name, resolve});
  }));
  const controller = createHealthRefreshController((next, busy) => {
    state = next;
    probing = busy;
    publishes++;
  });
  const respond = (index: number, service: ServiceManifest, status = 200) => {
    assert.equal(pending[index].name, service.name);
    pending[index].resolve(new Response(JSON.stringify({
      kind:'observed', source:'live', serviceName:service.name,
      checkedAt:'2026-12-01T00:00:00Z', endpoint:new URL('/healthz',service.base_url!).href,
      httpStatus:status, network:service.network,
      asset:'0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A',
      networkMatched:true, assetMatched:true, facilitatorReachable:true,
    }), {headers:{'Content-Type':'application/json'}}));
  };
  t.after(() => {
    controller.dispose();
    // 断言失败时也释放尚未处理的模拟传输；页面控制器不能再发布结果。
    for (const entry of pending) entry.resolve(new Response('{}', {status:503}));
    if (storage) Object.defineProperty(globalThis, 'sessionStorage', storage);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  });
  return {controller, pending, respond, state:() => state, probing:() => probing,
    publishes:() => publishes, cache:() => cache === undefined ? undefined : JSON.parse(cache)};
}

test('a newer single probe survives an older batch in displayed state and session cache', async t => {
  const h = setup(t);
  const batch = h.controller.refreshAll(services);
  const single = h.controller.refreshOne(services[0]);
  h.respond(2, services[0]);
  await single;
  assert.equal(h.state()[services[0].name].status, 'healthy');
  assert.equal(h.probing(), true);
  h.respond(0, services[0], 503);
  h.respond(1, services[1]);
  await batch;
  assert.equal(h.state()[services[0].name].status, 'healthy');
  assert.equal(h.state()[services[1].name].status, 'healthy');
  assert.equal(h.cache()[services[0].name].status, 'healthy');
  assert.equal(h.probing(), false);
});

test('an obsolete batch cannot clear the newer batch busy flag or publish stale results', async t => {
  const h = setup(t);
  const old = h.controller.refreshAll([services[0]]);
  const current = h.controller.refreshAll([services[0]]);
  h.respond(0, services[0], 503);
  await old;
  assert.equal(h.probing(), true);
  assert.equal(h.state()[services[0].name], undefined);
  h.respond(1, services[0]);
  await current;
  assert.equal(h.state()[services[0].name].status, 'healthy');
  assert.equal(h.probing(), false);
});

test('a later batch supersedes an earlier single probe for the same service', async t => {
  const h = setup(t);
  const seed = h.controller.refreshAll([services[0]]);
  h.respond(0, services[0]);
  await seed;
  const old = h.controller.refreshOne(services[0]);
  const current = h.controller.refreshAll([services[0]]);
  h.respond(2, services[0]);
  await current;
  h.respond(1, services[0], 503);
  await old;
  assert.equal(h.state()[services[0].name].status, 'healthy');
  assert.equal(h.cache()[services[0].name].status, 'healthy');
});

test('single probes for different services both retain their latest observations', async t => {
  const h = setup(t);
  const seed = h.controller.refreshAll(services);
  h.respond(0, services[0], 503);
  h.respond(1, services[1], 503);
  await seed;
  const a = h.controller.refreshOne(services[0]);
  const b = h.controller.refreshOne(services[1]);
  h.respond(3, services[1]);
  await b;
  assert.equal(h.state()[services[0].name].status, 'down');
  h.respond(2, services[0]);
  await a;
  assert.equal(h.state()[services[0].name].status, 'healthy');
  assert.equal(h.state()[services[1].name].status, 'healthy');
});

test('two single probes for one service keep the most recently requested result', async t => {
  const h = setup(t);
  const seed = h.controller.refreshAll([services[0]]);
  h.respond(0, services[0]);
  await seed;
  const old = h.controller.refreshOne(services[0]);
  const current = h.controller.refreshOne(services[0]);
  h.respond(2, services[0]);
  await current;
  h.respond(1, services[0], 503);
  await old;
  assert.equal(h.state()[services[0].name].status, 'healthy');
  assert.equal(h.cache()[services[0].name].status, 'healthy');
});

test('directory replacement discards old targets and ignores a stale detail recheck', async t => {
  const h = setup(t);
  const old = h.controller.refreshAll(services);
  const replacement = {...services[0], base_url:'https://replacement.example'};
  const current = h.controller.refreshAll([replacement]);
  await h.controller.refreshOne(services[0]);
  assert.equal(h.pending.length, 3);
  h.respond(0, services[0], 503);
  h.respond(1, services[1]);
  await old;
  h.respond(2, replacement);
  await current;
  assert.equal(h.state()[replacement.name].endpointChecked, 'https://replacement.example/healthz');
  assert.equal(h.state()[services[1].name], undefined);
  assert.equal(h.cache()[services[1].name], undefined);
});

test('disposed controllers cannot publish or persist an in-flight observation', async t => {
  const h = setup(t);
  const batch = h.controller.refreshAll([services[0]]);
  const publishes = h.publishes();
  const cache = h.cache();
  h.controller.dispose();
  h.respond(0, services[0]);
  await batch;
  assert.equal(h.publishes(), publishes);
  assert.deepEqual(h.cache(), cache);
});

test('storage denial keeps the current observed result usable', async t => {
  const h = setup(t, true);
  const batch = h.controller.refreshAll([services[0]]);
  h.respond(0, services[0]);
  await batch;
  assert.equal(h.state()[services[0].name].status, 'healthy');
  assert.equal(h.probing(), false);
  assert.equal(h.cache(), undefined);
});

test('equivalent directory refreshes keep the current batch and a source switch drops its evidence', async t => {
  const h = setup(t);
  const demo = {source: 'demo', coalesce: true} as const;
  const service = services[0];
  const current = h.controller.refreshAll([service], demo);
  const refresh = h.controller.refreshAll([{...service, description: 'Updated'}], demo);
  assert.equal(h.pending.length, 1);
  h.respond(0, service);
  await Promise.all([current, refresh]);
  assert.equal(h.state()[service.name].status, 'healthy');

  const manual = h.controller.refreshOne(service);
  const official = h.controller.refreshAll([service], {source: 'official', coalesce: true});
  assert.equal(h.state()[service.name], undefined);
  assert.deepEqual(h.cache(), {});
  h.respond(1, service);
  await manual;
  assert.equal(h.state()[service.name], undefined);
  h.respond(2, service, 503);
  await official;
  assert.equal(h.state()[service.name].status, 'down');
  assert.equal(h.cache()[service.name].status, 'down');
});

test('repeated directory polls preserve queued probes and do not start an idle batch', async t => {
  const h = setup(t);
  const targets = Array.from({length: 6}, (_, i) => ({...services[0], name: 'weather-' + i}));
  const directory = {source: 'demo', onlyIfChanged: true} as const;
  const batch = h.controller.refreshAll(targets, directory);
  assert.equal(h.pending.length, 4);

  // A changed title or order must not reset the queue behind the four active requests.
  const reordered = targets.map(s => ({...s, display_name: 'Updated ' + s.name})).reverse();
  await h.controller.refreshAll(reordered, directory);
  h.respond(0, targets[0]);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(h.pending.length, 5);
  await h.controller.refreshAll([...targets], directory);
  h.respond(1, targets[1]);
  await new Promise<void>(resolve => setImmediate(resolve));
  assert.equal(h.pending.length, 6);
  for (let i = 2; i < targets.length; i++) h.respond(i, targets[i]);
  await batch;
  assert.equal(h.probing(), false);
  assert.deepEqual(Object.keys(h.state()).sort(), targets.map(s => s.name));
  assert.deepEqual(h.cache(), h.state());

  const publishes = h.publishes();
  await h.controller.refreshAll(reordered, directory);
  assert.equal(h.publishes(), publishes);
  assert.equal(h.pending.length, targets.length);

  const next = {...targets[0], base_url: 'https://new.example'};
  const replacement = h.controller.refreshAll([next], directory);
  h.respond(6, next);
  await replacement;
  assert.equal(h.state()[next.name].endpointChecked, 'https://new.example/healthz');
});

test('removed and replaced targets leave storage before the next request finishes', async t => {
  const h = setup(t);
  const [stable, changed] = services;
  const removed = {...stable, name: 'removed'};
  const seed = h.controller.refreshAll([stable, changed, removed]);
  h.respond(0, stable);
  h.respond(1, changed);
  h.respond(2, removed);
  await seed;

  const expected = {[stable.name]: h.state()[stable.name]};
  const replacement = {...changed, base_url: 'https://new.example'};
  const next = h.controller.refreshAll([replacement, {...stable, description: 'New metadata'}]);
  assert.deepEqual(h.state(), expected);
  assert.deepEqual(h.cache(), expected);
  h.respond(3, replacement);
  h.respond(4, stable);
  await next;

  const switched = {...stable, network: 'eip155:2366'} as const;
  const pending = h.controller.refreshAll([switched]);
  assert.deepEqual(h.state(), {});
  assert.deepEqual(h.cache(), {});
  h.respond(5, switched, 503);
  await pending;
  await h.controller.refreshAll([]);
  assert.deepEqual(h.cache(), {});
});
