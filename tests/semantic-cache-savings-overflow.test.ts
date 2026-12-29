import assert from 'node:assert/strict';
import test from 'node:test';
import { SemanticCacheOracle } from '../src/lib/semantic-cache-oracle.js';
const PROVIDER = '0x' + '1'.repeat(40);

test('repeated lookups with huge base prices keep savings totals finite', () => {
  const oracle = new SemanticCacheOracle();
  oracle.register({ prompt: 'huge', responsePayload: 'answer', provider: PROVIDER, basePriceUsd: 5e304 });
  for (let i = 0; i < 5000; i++) {
    const result = oracle.lookup('huge', PROVIDER);
    assert.equal(result.hit, true);
    assert.equal(Number.isFinite(result.savingsUsd), true);
    assert.equal(Number.isFinite(result.entry?.totalSavingsUsd), true);
  }
  assert.equal(Number.isFinite(oracle.getMetrics().totalUsdSaved), true);
  assert.ok(oracle.getMetrics().totalUsdSaved > 0);
  assert.ok(oracle.getMetrics().totalUsdSaved <= Number.MAX_VALUE);
});
