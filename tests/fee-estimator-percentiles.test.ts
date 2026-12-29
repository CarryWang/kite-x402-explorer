import assert from 'node:assert/strict';
import test from 'node:test';
import { computeFeeRecommendations } from '../src/utils/fee-estimator.ts';

test('fee tiers interpolate between observations instead of repeating the minimum', () => {
  const tiers = computeFeeRecommendations({
    baseFeeGwei: 0.1,
    priorityFeeSamplesGwei: [0.01, 0.02],
  });
  assert.deepEqual(tiers.map((tier) => tier.maxPriorityFeePerGasGwei), [0.0125, 0.015, 0.0175]);
  assert.deepEqual(tiers.map((tier) => tier.maxFeePerGasGwei), [0.2125, 0.215, 0.2175]);
});

test('fee tiers stay ordered for small unsorted sample sets', () => {
  const tiers = computeFeeRecommendations({
    baseFeeGwei: 1,
    priorityFeeSamplesGwei: [3, 1, 2],
  });
  assert.deepEqual(tiers.map((tier) => tier.maxPriorityFeePerGasGwei), [1.5, 2, 2.5]);
  assert.deepEqual(tiers.map((tier) => tier.maxFeePerGasGwei), [3.5, 4, 4.5]);
});
