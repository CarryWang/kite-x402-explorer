import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeQuoteDigest,
  createMarketOracle,
  type FeeQuote,
} from '../src/lib/dynamic-fee-market-oracle.js';

const provider = '0x1111111111111111111111111111111111111111' as const;
const client = '0x2222222222222222222222222222222222222222' as const;

test('calculatePriorityTip rejects unknown tiers instead of silently charging no tip', () => {
  const oracle = createMarketOracle(undefined, 'local-key');
  assert.throws(() => oracle.calculatePriorityTip(10_000n, 'free' as any), /priority tier/i);
  assert.throws(() => oracle.calculatePriorityTip(10_000n, 'toString' as any), /priority tier/i);
  assert.throws(() => oracle.calculatePriorityTip(-1n, 'standard'), /base fee/i);
  assert.throws(() => oracle.calculatePriorityTip(10_000 as any, 'standard'), /base fee/i);
});

test('generateQuote rejects invalid tiers before counting a quote', () => {
  const oracle = createMarketOracle(undefined, 'local-key');
  oracle.registerProvider(provider, 100, 2000n, 1000);
  const before = oracle.getMarketState(provider);

  assert.throws(
    () => oracle.generateQuote({ providerAddress: provider, clientAddress: client, priorityTier: 'vip' as any }, 1000),
    /priority tier/i
  );
  assert.deepEqual(oracle.getMarketState(provider), before);
  assert.equal(oracle.getMarketState(provider)?.totalQuotesIssued, 0);
});

test('verifyQuote rejects a quote that names an unknown priority tier', () => {
  const oracle = createMarketOracle(undefined, 'local-key');
  oracle.registerProvider(provider, 100, 2000n, 1000);
  const quote = oracle.generateQuote({ providerAddress: provider, clientAddress: client, priorityTier: 'standard' }, 1000);
  const unsigned = { ...quote, priorityTier: 'vip' as any };
  delete (unsigned as Partial<FeeQuote>).quoteDigest;
  const forged = { ...unsigned, quoteDigest: computeQuoteDigest(unsigned, 'local-key') };

  assert.deepEqual(oracle.verifyQuote(forged, 1010), { valid: false, reason: 'INVALID_PRIORITY_TIER' });
});

test('registerProvider rejects a non-bigint initial base fee', () => {
  const oracle = createMarketOracle(undefined, 'local-key');
  assert.throws(() => oracle.registerProvider(provider, 100, 2000 as any, 1000), /initialbasefeeunits out of bounds/i);
});
