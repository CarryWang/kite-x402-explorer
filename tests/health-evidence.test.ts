import test from 'node:test';
import assert from 'node:assert/strict';
import { displayHealth, currentLatency } from '../src/lib/health-evidence.ts';
import type { ServiceHealthStatus } from '../src/types/health.ts';

const now = Date.parse('2026-12-20T00:00:00Z');
const sample: ServiceHealthStatus = {
  serviceName: 'weather', status: 'healthy', latencyMs: 83, httpStatus: 200,
  networkMatched: true, assetMatched: true, facilitatorReachable: true,
  lastCheckedAt: new Date(now).toISOString(), endpointChecked: 'https://weather.example/healthz',
};

test('age out observations at two minutes in order without changing the stored results', () => {
  const results = {
    weather: sample,
    news: {...sample, serviceName: 'news', status: 'down' as const, httpStatus: 503,
      lastCheckedAt: new Date(now + 1000).toISOString()},
  };
  const before = displayHealth(results, false, now + 119_999);
  assert.equal(currentLatency(before.healthMap.weather), 83);
  assert.equal(before.nextExpiry, now + 120_000);
  const first = displayHealth(results, false, before.nextExpiry);
  assert.equal(first.healthMap.weather.status, 'stale');
  assert.equal(currentLatency(first.healthMap.weather), null);
  assert.equal(first.healthMap.news.status, 'down');
  assert.equal(first.nextExpiry, now + 121_000);
  const last = displayHealth(results, false, first.nextExpiry);
  assert.equal(last.healthMap.news.status, 'stale');
  assert.equal(last.nextExpiry, Infinity);
  assert.equal(results.weather.status, 'healthy');
  assert.equal(results.news.status, 'down');
});

test('stale directory data suspends verification and leaves blocked probes distinct', () => {
  const results = {
    weather: sample,
    blocked: {...sample, serviceName: 'blocked', status: 'unavailable' as const},
  };
  const stale = displayHealth(results, true, now);
  assert.equal(stale.healthMap.weather.status, 'stale');
  assert.match(stale.healthMap.weather.details!, /directory snapshot is stale/);
  assert.equal(stale.healthMap.blocked.status, 'unavailable');
  assert.equal(stale.nextExpiry, Infinity);
  assert.equal(displayHealth(results, false, now).healthMap.weather.status, 'healthy');
});

test('malformed or future-dated observations cannot supply current latency or extend the timer', () => {
  for (const lastCheckedAt of ['not a date', '2026-02-30T00:00:00Z', new Date(now + 60_000).toISOString()]) {
    const result = displayHealth({weather: {...sample, lastCheckedAt}}, false, now);
    assert.equal(result.healthMap.weather.status, 'unavailable');
    assert.equal(currentLatency(result.healthMap.weather), null);
    assert.equal(result.nextExpiry, Infinity);
  }
});

test('an invalid display clock cannot keep stale or future observations healthy', () => {
  const expired = {...sample, lastCheckedAt: new Date(now - 180_000).toISOString()};
  for (const clock of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.throws(() => displayHealth({weather: expired}, false, clock), RangeError);
    assert.throws(() => displayHealth({weather: sample}, false, clock), RangeError);
  }
});
