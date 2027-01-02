import assert from 'node:assert/strict';
import test from 'node:test';
import { MerchantFeeTierEngine, type FeeTier } from '../src/lib/merchant-fee-tier-engine.js';

const tier = (overrides: Partial<FeeTier> = {}): FeeTier => ({
  id: 'standard', name: 'Standard', minVolumeUsd: 0, baseFeeBps: 50, rebatePercent: 0, maxFeeCapUsd: 25,
  ...overrides,
});

test('fee tier configuration must be an array of identifiable tiers', () => {
  for (const invalid of [null, 'tiers', { 0: tier() }, [null], [tier({ id: '  ' })], [tier({ name: '' })]]) {
    assert.throws(
      () => new MerchantFeeTierEngine(invalid as unknown as FeeTier[]),
      /Invalid fee tier configuration/,
      String(invalid && JSON.stringify(invalid)),
    );
  }
});

test('fee tier configuration rejects duplicate ids and volume thresholds', () => {
  assert.throws(
    () => new MerchantFeeTierEngine([tier(), tier({ minVolumeUsd: 10_000 })]),
    /duplicate tier id/i,
  );
  assert.throws(
    () => new MerchantFeeTierEngine([tier(), tier({ id: 'other', name: 'Other' })]),
    /duplicate volume threshold/i,
  );
});

test('valid custom tiers stay usable and are copied before sorting', () => {
  const input = [
    tier({ id: 'high', name: 'High', minVolumeUsd: 100 }),
    tier(),
  ];
  const engine = new MerchantFeeTierEngine(input);
  input[0].baseFeeBps = 9999;
  input[0].minVolumeUsd = -1;
  assert.equal(engine.getTierForVolume(200).id, 'high');
  assert.equal(engine.calculateFee(200, 100).tier.baseFeeBps, 50);
});
