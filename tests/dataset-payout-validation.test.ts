import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateWeightedRevenueShare } from '../src/lib/dataset-revenue-share.js';

const alice = '0x0000000000000000000000000000000000000001' as const;
const bob = '0x0000000000000000000000000000000000000002' as const;

test('dataset revenue share rejects negative pools and keeps zero pools empty', () => {
  assert.throws(() => calculateWeightedRevenueShare(-1n, []), /pool/i);
  assert.deepEqual(calculateWeightedRevenueShare(0n, []), {
    totalTokens: 0,
    averageQualityBps: 0,
    totalContributors: 0,
    totalPayoutWei: 0n,
    dustRefundWei: 0n,
    payouts: [],
  });
});

test('dataset revenue share rejects malformed and zero contributor addresses', () => {
  for (const contributorAddress of [
    'not-an-address',
    '0x1234',
    '0x0000000000000000000000000000000000000000',
    `0x${'g'.repeat(40)}`,
  ]) {
    assert.throws(() => calculateWeightedRevenueShare(100n, [
      { contributorAddress: contributorAddress as `0x${string}`, acceptedTokensCount: 10, qualityScoreBps: 8000 },
    ]), /address/i);
  }
});

test('dataset revenue share validates all contributors and preserves payout conservation', () => {
  assert.throws(() => calculateWeightedRevenueShare(100n, [
    { contributorAddress: alice, acceptedTokensCount: 10, qualityScoreBps: 8000 },
    { contributorAddress: '0x0000000000000000000000000000000000000000', acceptedTokensCount: 10, qualityScoreBps: 1000 },
  ]), /address/i);

  const summary = calculateWeightedRevenueShare(100n, [
    { contributorAddress: alice, acceptedTokensCount: 3, qualityScoreBps: 6000 },
    { contributorAddress: bob, acceptedTokensCount: 5, qualityScoreBps: 8000 },
  ]);
  const allocated = summary.payouts.reduce((sum, payout) => sum + payout.allocatedWei, 0n);
  assert.equal(allocated + summary.dustRefundWei, 100n);
  assert.equal(summary.totalPayoutWei, 100n);
  assert.equal(summary.totalContributors, 2);
  assert.deepEqual(summary.payouts.map((payout) => payout.contributorAddress), [alice, bob]);
});
