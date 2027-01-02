import assert from 'node:assert/strict';
import test from 'node:test';
import { computeFeeRecommendations, type FeeMarketObservation } from '../src/utils/fee-estimator.js';

test('computeFeeRecommendations safely returns [] for non-array samples and overflowing fees', () => {
  assert.deepEqual(
    computeFeeRecommendations({
      baseFeeGwei: 1,
      priorityFeeSamplesGwei: null as unknown as number[],
    }),
    [],
  );
  assert.deepEqual(
    computeFeeRecommendations({
      baseFeeGwei: 1e308,
      priorityFeeSamplesGwei: [1],
    }),
    [],
  );
  assert.deepEqual(
    computeFeeRecommendations({
      baseFeeGwei: 5e307,
      priorityFeeSamplesGwei: [Number.MAX_VALUE, Number.MAX_VALUE],
    }),
    [],
  );
  assert.deepEqual(
    computeFeeRecommendations({
      baseFeeGwei: 1,
      priorityFeeSamplesGwei: ['0.5' as unknown as number, Number.NaN, -1],
    } as FeeMarketObservation),
    [],
  );
});

test('computeFeeRecommendations keeps maxFeePerGas at or above base fee plus priority after rounding', () => {
  const cases = [
    { baseFeeGwei: 0.00001, priorityFeeSamplesGwei: [0, 0, 0] },
    { baseFeeGwei: 0.00003, priorityFeeSamplesGwei: [0.00008] },
  ];
  for (const observation of cases) {
    const tiers = computeFeeRecommendations(observation);
    assert.equal(tiers.length, 3);
    for (const tier of tiers) {
      const floor = observation.baseFeeGwei + tier.maxPriorityFeePerGasGwei;
      assert.ok(
        tier.maxFeePerGasGwei >= floor,
        `expected maxFee (${tier.maxFeePerGasGwei}) >= base plus priority (${floor})`,
      );
      assert.ok(tier.maxFeePerGasGwei > 0);
    }
  }
});

test('computeFeeRecommendations preserves EIP-1559 invariant maxFeePerGas >= maxPriorityFeePerGas for sub-0.0001 Gwei fees', () => {
  const tiers = computeFeeRecommendations({
    baseFeeGwei: 0.00001,
    priorityFeeSamplesGwei: [0.00001, 0.00002, 0.00003],
  });

  assert.equal(tiers.length, 3);
  for (const tier of tiers) {
    assert.ok(
      tier.maxFeePerGasGwei >= tier.maxPriorityFeePerGasGwei,
      `expected maxFee (${tier.maxFeePerGasGwei}) >= priority (${tier.maxPriorityFeePerGasGwei})`,
    );
    assert.ok(tier.maxFeePerGasGwei > 0);
  }
});
