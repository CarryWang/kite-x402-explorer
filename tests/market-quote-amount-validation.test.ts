import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeQuoteDigest,
  createMarketOracle,
  type FeeQuote,
} from '../src/lib/dynamic-fee-market-oracle.ts';

const provider = '0x1111111111111111111111111111111111111111' as const;
const client = '0x2222222222222222222222222222222222222222' as const;

function oracle() {
  const value = createMarketOracle({ quoteTtlSeconds: 60 }, 'local-key');
  value.registerProvider(provider, 100, 10_000n, 1000);
  return value;
}

test('verified quotes keep bigint fee amounts and drive pricing arithmetic', () => {
  const value = oracle();
  const quote = value.generateQuote(
    { providerAddress: provider, clientAddress: client, priorityTier: 'standard' },
    1000,
  );
  const result = value.verifyQuote(quote, 1010);
  assert.equal(result.valid, true);
  assert.equal(typeof result.effectiveFeeUnits, 'bigint');
  assert.equal(result.effectiveFeeUnits, quote.totalFeeUnits);
});

test('string amounts from a serialized quote are rejected instead of returned as bigint', () => {
  const value = oracle();
  const quote = value.generateQuote(
    { providerAddress: provider, clientAddress: client, priorityTier: 'standard' },
    1000,
  );
  // These string values produce the same canonical digest input as the signed bigints.
  const serialized = {
    ...quote,
    baseFeeUnits: quote.baseFeeUnits.toString(),
    priorityTipUnits: quote.priorityTipUnits.toString(),
    totalFeeUnits: quote.totalFeeUnits.toString(),
  } as unknown as FeeQuote;

  assert.deepEqual(value.verifyQuote(serialized, 1010), {
    valid: false,
    reason: 'TAMPERED_DIGEST',
  });
});

test('signed quotes with a wrong priority tip or total are rejected', () => {
  const value = oracle();
  const quote = value.generateQuote(
    { providerAddress: provider, clientAddress: client, priorityTier: 'standard' },
    1000,
  );
  const wrongTip = {
    ...quote,
    priorityTipUnits: 500n,
    totalFeeUnits: quote.baseFeeUnits + 500n,
  };
  delete (wrongTip as Partial<FeeQuote>).quoteDigest;
  const signedWrongTip = {
    ...wrongTip,
    quoteDigest: computeQuoteDigest(wrongTip, 'local-key'),
  };

  assert.deepEqual(value.verifyQuote(signedWrongTip, 1010), {
    valid: false,
    reason: 'TAMPERED_DIGEST',
  });

  const wrongTotal = { ...quote, totalFeeUnits: quote.totalFeeUnits + 1n };
  delete (wrongTotal as Partial<FeeQuote>).quoteDigest;
  const signedWrongTotal = {
    ...wrongTotal,
    quoteDigest: computeQuoteDigest(wrongTotal, 'local-key'),
  };
  assert.deepEqual(value.verifyQuote(signedWrongTotal, 1010), {
    valid: false,
    reason: 'TAMPERED_DIGEST',
  });
});
