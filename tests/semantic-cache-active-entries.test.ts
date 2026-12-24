import test from 'node:test';
import assert from 'node:assert/strict';
import { SemanticCacheOracle } from '../src/lib/semantic-cache-oracle.js';

const PROVIDER = '0x1111111111111111111111111111111111111111';

test('expired cache entries are not reported as active before a lookup prunes them', () => {
  const oracle = new SemanticCacheOracle();
  const short = oracle.register({
    prompt: 'short-lived',
    responsePayload: 'answer',
    provider: PROVIDER,
    basePriceUsd: 1,
    ttlSeconds: 60,
  });
  oracle.register({
    prompt: 'long-lived',
    responsePayload: 'answer',
    provider: PROVIDER,
    basePriceUsd: 1,
    ttlSeconds: 600,
  });

  assert.equal(oracle.getMetrics(short.cachedAt + 59).activeEntries, 2);
  assert.equal(oracle.getMetrics(short.cachedAt + 60).activeEntries, 1);
  assert.equal(oracle.getMetrics(short.cachedAt + 599).activeEntries, 1);
  assert.equal(oracle.getMetrics(short.cachedAt + 600).activeEntries, 0);
});

test('metrics reject invalid clocks without changing counters', () => {
  const oracle = new SemanticCacheOracle();
  oracle.register({ prompt: 'clock', responsePayload: 'answer', provider: PROVIDER, basePriceUsd: 1 });
  const before = oracle.getMetrics();
  for (const now of [Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5]) {
    assert.throws(() => oracle.getMetrics(now), /clock/i);
  }
  assert.deepEqual(oracle.getMetrics(), before);
});
