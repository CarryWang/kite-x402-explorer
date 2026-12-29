import assert from 'node:assert/strict';
import test from 'node:test';
import {batchProbeServices, getCachedHealthMap, probeServiceHealth} from '../src/services/health-prober.ts';
import {INITIAL_SERVICES} from '../src/services/sample-services.ts';
import {isProbeResult} from '../src/types/probe.ts';

test('only consistent cache records for the current directory and service can be restored', async (t) => {
  let raw = '';
  let full = false;
  t.mock.method(globalThis, 'fetch', async () => new Response('', {status: 503}));
  const original = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: {
      getItem: () => raw,
      setItem: (_key: string, value: string) => {
        if (full) throw new Error('Storage quota exceeded');
        raw = value;
      },
      removeItem: () => {raw = '';},
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'sessionStorage', original);
    else Reflect.deleteProperty(globalThis, 'sessionStorage');
  });
  const service = INITIAL_SERVICES[0];
  for (const invalid of ['{', 'null', '[]', '42']) {
    raw = invalid;
    assert.deepEqual(getCachedHealthMap([service], 'demo'), {}, invalid);
  }
  const results = await batchProbeServices([service], undefined, 'demo');
  assert.deepEqual(getCachedHealthMap([service], 'demo'), results);
  assert.deepEqual(getCachedHealthMap([service], 'official'), {});
  assert.deepEqual(getCachedHealthMap([{...service, network: 'eip155:2366'}], 'demo'), {});
  assert.deepEqual(getCachedHealthMap([{...service, base_url: service.base_url + '/v2'}], 'demo'), {});
  assert.deepEqual(getCachedHealthMap([], 'demo'), {});
  assert.deepEqual(getCachedHealthMap([service], null), {});
  await batchProbeServices([]);
  assert.deepEqual(getCachedHealthMap([service], 'demo'), results);

  const result = results[service.name];
  for (const corrupt of [
    {lastCheckedAt: '2026-02-30T12:00:00.000Z'}, {lastCheckedAt: '0'},
    {status: 'down', httpStatus: null}, {status: 'down', httpStatus: 200},
    {status: 'unavailable', networkMatched: true}, {status: 'stale'},
    {targetKey: undefined}, {targetKey: {}}, {targetKey: 'invalid'},
    {endpointChecked: 'https://other.example/healthz'}, {serviceName: 'different'},
    {lastCheckedAt: 'invalid'}, {httpStatus: 700}, {latencyMs: -1}, {latencyMs: 'slow'}, {status: 'unknown'},
    {status: 'healthy', httpStatus: 200, networkMatched: true, assetMatched: true, facilitatorReachable: true, latencyMs: 800},
    {status: 'healthy', httpStatus: 200}, {status: 'degraded', httpStatus: 503},
  ]) {
    raw = JSON.stringify({[service.name]: {...result, ...corrupt}});
    assert.deepEqual(getCachedHealthMap([service], 'demo'), {}, JSON.stringify(corrupt));
  }
  const other = {...service, name: 'constructor'};
  const both = await batchProbeServices([service, other], undefined, 'demo');
  assert.deepEqual(getCachedHealthMap([service, other], 'demo'), both);
  raw = JSON.stringify({...both, [other.name]: {...both[other.name], latencyMs: 'slow'}});
  assert.deepEqual(getCachedHealthMap([service, other], 'demo'), {[service.name]: both[service.name]});

  full = true;
  const next = await batchProbeServices([service], undefined, 'official');
  assert.equal(next[service.name].httpStatus, 503);
  assert.equal(raw, '');
});

test('health probe never substitutes simulated success for failed evidence', async () => {
  const original = globalThis.fetch;
  const service = INITIAL_SERVICES[0];
  try {
    globalThis.fetch = async () => {throw new Error('offline');};
    assert.equal((await probeServiceHealth(service)).status,'unavailable');
    globalThis.fetch = async () => new Response('{}',{status:404});
    assert.equal((await probeServiceHealth(service)).status,'unavailable');
    const live = {kind:'observed',source:'live',serviceName:service.name,
      checkedAt:new Date().toISOString(),endpoint:new URL('/healthz',service.base_url!).href,
      httpStatus:200,network:service.network,asset:'0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A',
      networkMatched:true,assetMatched:true,facilitatorReachable:true};
    for (const change of [{facilitatorReachable:false},{source:'simulated'},{network:undefined}, {asset:undefined}]) {
      globalThis.fetch = async () => Response.json({...live,...change});
      assert.notEqual((await probeServiceHealth(service)).status,'healthy');
    }
    globalThis.fetch = async () => Response.json(live);
    assert.equal((await probeServiceHealth(service)).status,'healthy');
    globalThis.fetch = async () => new Response('invalid JSON');
    assert.equal((await probeServiceHealth(service)).status,'unavailable');
  } finally {globalThis.fetch = original;}
});

test('browser accepts only typed observations for the requested service and endpoint', async () => {
  const original = globalThis.fetch;
  const service = INITIAL_SERVICES[0];
  const observed = {
    kind: 'observed', source: 'live', serviceName: service.name,
    checkedAt: new Date().toISOString(), endpoint: new URL('/healthz', service.base_url!).href,
    httpStatus: 200, network: service.network,
    asset: '0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A',
    networkMatched: true, assetMatched: true, facilitatorReachable: true,
  };
  try {
    globalThis.fetch = async () => Response.json(observed);
    assert.equal((await probeServiceHealth(service)).status, 'healthy');
    for (const change of [
      {kind: undefined}, {serviceName: 'another-service'},
      {endpoint: 'https://different.example/healthz'}, {httpStatus: 503},
      {checkedAt: 'not-a-date'}, {checkedAt: '2026-02-30T12:00:00Z'}, {checkedAt: '0'},
    ]) {
      globalThis.fetch = async () => Response.json({...observed, ...change});
      const result = await probeServiceHealth(service);
      assert.equal(result.status, 'httpStatus' in change ? 'down' : 'unavailable', JSON.stringify(change));
    }
    // A failed probe transport cannot turn a 200 observation into a service failure.
    globalThis.fetch = async () => Response.json(observed, {status: 503});
    assert.equal((await probeServiceHealth(service)).status, 'unavailable');
    globalThis.fetch = async () => Response.json({...observed, httpStatus:429}, {status:502});
    const failed = await probeServiceHealth(service);
    assert.equal(failed.status, 'down');
    assert.equal(failed.httpStatus, 429);
    assert.equal(failed.lastCheckedAt, observed.checkedAt);

    globalThis.fetch = async () => Response.json({
      kind:'unavailable', source:'none', serviceName:service.name,
      checkedAt:observed.checkedAt, reason:'official_disabled',
    }, {status:503});
    const unavailable = await probeServiceHealth(service);
    assert.equal(unavailable.status, 'unavailable');
    assert.equal(unavailable.httpStatus, 503);
    assert.equal(unavailable.lastCheckedAt, observed.checkedAt);
    assert.equal(unavailable.details, 'Probe unavailable: official disabled');

    assert.equal(isProbeResult({
      kind:'unavailable', source:'none', serviceName:service.name,
      checkedAt:observed.checkedAt, reason:['official_disabled'],
    }), false);
  } finally {
    globalThis.fetch = original;
  }
});

test('HTTP probe failures preserve status without requiring a JSON body', async () => {
  const original = globalThis.fetch;
  try {
    for (const [status, body] of [[502, '<html>Bad Gateway</html>'], [503, '']] as const) {
      const response = new Response(body, {status});
      globalThis.fetch = async () => response;
      const result = await probeServiceHealth(INITIAL_SERVICES[0]);
      assert.equal(result.status, 'unavailable');
      assert.equal(result.httpStatus, status);
      assert.equal(result.details, 'Probe failed with HTTP ' + status);
      assert.equal(result.facilitatorReachable, false);
      assert.equal(response.bodyUsed, false, 'non-JSON errors do not need to wait for the body');
    }
  } finally {globalThis.fetch = original;}
});

test('an invalid service URL does not discard other batch probe results', async () => {
  const original = globalThis.fetch;
  const valid = INITIAL_SERVICES[0];
  const invalid = {...valid, name: 'invalid-url-service', base_url: 'not a URL'};
  const calls: string[] = [];
  try {
    globalThis.fetch = async (input) => {
      calls.push(String(input));
      return new Response('', {status: 503});
    };
    const results = await batchProbeServices([invalid, valid]);
    assert.deepEqual(Object.keys(results).sort(), [invalid.name, valid.name].sort());
    assert.equal(results[invalid.name].status, 'unavailable');
    assert.equal(results[invalid.name].httpStatus, null);
    assert.equal(results[valid.name].httpStatus, 503);
    assert.deepEqual(calls, ['/api/probe/' + encodeURIComponent(valid.name)]);
  } finally {globalThis.fetch = original;}
});

test('overlapping batches and manual browser probes share four request slots', async () => {
  const original = globalThis.fetch;
  let release = () => {};
  const gate = new Promise<void>(resolve => { release = resolve; });
  let active = 0;
  let peak = 0;
  const services = Array.from({length:7}, (_, index) => ({
    ...INITIAL_SERVICES[0], name:'test-service-' + index,
  }));
  globalThis.fetch = async () => {
    active++;
    peak = Math.max(peak, active);
    await gate;
    active--;
    return new Response('', {status:503});
  };
  const first = batchProbeServices(services);
  const second = batchProbeServices(services);
  const manual = probeServiceHealth(services[0]);
  try {
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(active, 4);
  } finally {
    release();
    try {
      const [firstBatch, secondBatch, one] = await Promise.all([first, second, manual]);
      assert.equal(Object.keys(firstBatch).length, services.length);
      assert.equal(Object.keys(secondBatch).length, services.length);
      assert.equal(one.httpStatus, 503);
    } finally {
      globalThis.fetch = original;
    }
  }
  assert.equal(peak, 4);
});

test('cancelled batches abort active requests and skip entries that have not started', async () => {
  const original = globalThis.fetch;
  const controller = new AbortController();
  const services = Array.from({length:7}, (_, index) => ({
    ...INITIAL_SERVICES[0], name:'cancel-test-' + index,
  }));
  let started = 0;
  let aborted = 0;
  globalThis.fetch = async (_input, options) => new Promise<Response>((_resolve, reject) => {
    started++;
    const signal = options!.signal!;
    signal.addEventListener('abort', () => {
      aborted++;
      reject(signal.reason);
    }, {once:true});
  });
  try {
    const batch = batchProbeServices(services, controller.signal);
    const cancelled = assert.rejects(batch, {name:'AbortError'});
    await new Promise<void>(resolve => setImmediate(resolve));
    try {
      assert.equal(started, 4);
    } finally {
      controller.abort();
      await cancelled;
    }
    assert.equal(started, 4);
    assert.equal(aborted, 4);
  } finally {
    globalThis.fetch = original;
  }
});

test('an active probe rejects with AbortError when its caller aborts', async () => {
  const original = globalThis.fetch;
  let signalStarted!: () => void;
  const started = new Promise<void>(resolve => { signalStarted = resolve; });
  let fetchCalls = 0;
  globalThis.fetch = async (_input, options) => {
    fetchCalls++;
    if (fetchCalls > 1) return new Response('', {status: 503});
    return new Promise<Response>((_resolve, reject) => {
      signalStarted();
      const signal = options!.signal!;
      signal.addEventListener('abort', () => reject(signal.reason), {once:true});
    });
  };
  try {
    const controller = new AbortController();
    const probe = probeServiceHealth(INITIAL_SERVICES[0], controller.signal);
    await started;
    controller.abort();
    await assert.rejects(probe, {name: 'AbortError'});

    const health = await probeServiceHealth(INITIAL_SERVICES[0]);
    assert.equal(health.status, 'unavailable');
    assert.equal(fetchCalls, 2, 'the aborted probe releases its slot for the next probe');
  } finally {
    globalThis.fetch = original;
  }
});

test('a queued probe can be cancelled while all four slots remain occupied', async t => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => {
    await gate;
    return new Response(null, {status:503});
  });
  const active = Array.from({length:4}, () => probeServiceHealth(INITIAL_SERVICES[0]));
  const controller = new AbortController();
  const queued = probeServiceHealth(INITIAL_SERVICES[0], controller.signal);
  const rejected = assert.rejects(queued, {name:'AbortError'});
  controller.abort();
  try {
    await Promise.race([rejected, new Promise<void>((_, reject) =>
      setImmediate(() => reject(new Error('Cancellation waited for a free slot'))))]);
  } finally {
    release();
    await Promise.all([...active, rejected]);
  }
  assert.equal(fetchMock.mock.callCount(), 4);
});
