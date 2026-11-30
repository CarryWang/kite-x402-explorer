import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateBatchThresholds } from '../src/lib/dataset-revenue-share.js';
const batch = {
  totalTokens: 10,
  averageQualityBps: 6000,
  totalContributors: 1,
  totalPayoutWei: 100n,
  dustRefundWei: 0n,
  payouts: [],
};
test('invalid quality policies cannot mark a dataset acceptable', () => {
  for (const threshold of [NaN, Infinity, -1, 10001, 0.5])
    assert.throws(() => evaluateBatchThresholds(batch, threshold));
});
test('zero, equality, default and maximum quality boundaries retain their meaning', () => {
  assert.equal(evaluateBatchThresholds(batch, 0).isAcceptable, true);
  assert.equal(evaluateBatchThresholds(batch, 6000).isAcceptable, true);
  assert.equal(evaluateBatchThresholds(batch).isAcceptable, false);
  assert.equal(evaluateBatchThresholds(batch, 10000).isAcceptable, false);
});
