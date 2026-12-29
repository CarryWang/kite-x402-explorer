import assert from 'node:assert/strict';
import test from 'node:test';
import { MerchantFeeTierEngine } from '../src/lib/merchant-fee-tier-engine.js';

test('fee tiers reject base fee rates above 10000 basis points', () => {
  for (const baseFeeBps of [10001, 20000, Number.MAX_VALUE]) {
    assert.throws(
      () => new MerchantFeeTierEngine([{
        id: 'too-high', name: 'Too high', minVolumeUsd: 0, baseFeeBps, rebatePercent: 0, maxFeeCapUsd: 100,
      }]),
      /Invalid fee tier configuration/,
      String(baseFeeBps),
    );
  }
  const engine = new MerchantFeeTierEngine([{
    id: 'full-fee', name: 'Full fee', minVolumeUsd: 0, baseFeeBps: 10000, rebatePercent: 0, maxFeeCapUsd: 100,
  }]);
  assert.equal(engine.calculateFee(0, 100).feeAmountUsd, 100);
});

test('large finite amounts keep fees, rebates, settlements, and rates finite', () => {
  const engine = new MerchantFeeTierEngine([{
    id: 'large-cap', name: 'Large cap', minVolumeUsd: 0,
    baseFeeBps: 50, rebatePercent: 20, maxFeeCapUsd: Number.MAX_VALUE,
  }]);
  const result = engine.calculateFee(0, 1e308);

  for (const value of [
    result.grossAmountUsd,
    result.feeAmountUsd,
    result.rebateAmountUsd,
    result.netSettlementUsd,
    result.effectiveRateBps,
  ]) {
    assert.equal(Number.isFinite(value), true);
  }
  assert.equal(result.feeAmountUsd, 5e305);
  assert.ok(Math.abs(result.rebateAmountUsd - 1e305) / 1e305 < 1e12);
  assert.ok(Math.abs(result.effectiveRateBps - 40) < 1e-9);
  assert.ok(Math.abs(result.netSettlementUsd - (1e308 - 4e305)) / 1e308 < 1e-12);
});

test('negative volume and invalid tier bounds are rejected', () => {
  const engine = new MerchantFeeTierEngine([{
    id: 'standard', name: 'Standard', minVolumeUsd: 0,
    baseFeeBps: 50, rebatePercent: 20, maxFeeCapUsd: 100,
  }]);

  assert.throws(() => engine.calculateFee(0, -1), /Invalid/);

  for (const overrides of [
    { rebatePercent: -1 },
    { maxFeeCapUsd: -1 },
  ]) {
    assert.throws(
      () => new MerchantFeeTierEngine([{
        id: 'invalid', name: 'Invalid', minVolumeUsd: 0,
        baseFeeBps: 50, rebatePercent: 20, maxFeeCapUsd: 100, ...overrides,
      }]),
      /Invalid fee tier configuration/,
      JSON.stringify(overrides),
    );
  }
});
