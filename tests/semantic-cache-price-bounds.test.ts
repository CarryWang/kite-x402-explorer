import assert from 'node:assert/strict';
import test from 'node:test';
import { SemanticCacheOracle } from '../src/lib/semantic-cache-oracle.js';

const PROVIDER = '0x1111111111111111111111111111111111111111';

test('large finite base prices keep discounted prices and savings finite', () => {
  const oracle = new SemanticCacheOracle();
  oracle.register({
    prompt: 'large price',
    responsePayload: 'answer',
    provider: PROVIDER,
    basePriceUsd: 1e308,
  });

  const result = oracle.lookup('large price', PROVIDER);
  assert.equal(result.hit, true);
  assert.equal(result.effectivePriceUsd, 2e307);
  assert.equal(result.savingsUsd, 8e307);
  assert.equal(Number.isFinite(result.entry?.totalSavingsUsd), true);
  assert.equal(Number.isFinite(oracle.getMetrics().totalUsdSaved), true);
});

test('a discounted price that underflows to zero is rejected before caching', () => {
  const oracle = new SemanticCacheOracle();
  assert.throws(() => oracle.register({
    prompt: 'too small',
    responsePayload: 'answer',
    provider: PROVIDER,
    basePriceUsd: Number.MIN_VALUE,
  }), /discounted price/i);
  assert.equal(oracle.getMetrics().activeEntries, 0);
});
