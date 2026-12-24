import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
import {
  isWithinChallengeWindow,
  formatDisputeDigest,
} from '../src/lib/dispute-arbiter.js';
const make = () => ({
  disputeId: 'd',
  txHash: `0x${'ab'.repeat(32)}` as const,
  payer: A,
  payee: B,
  paymentValueWei: 100n,
  challengerBondWei: 10n,
  reason: 'invalid_output_hash' as const,
  createdAtTimestamp: 1000,
  challengeWindowSeconds: 60,
  status: 'opened' as const,
});
test('invalid dispute windows cannot be treated as active or yield non-finite countdowns', () => {
  for (const duration of [Infinity, NaN, -1]) {
    const claim = { ...make(), challengeWindowSeconds: duration };
    assert.equal(isWithinChallengeWindow(claim, 1000), false);
    const digest = formatDisputeDigest(claim);
    assert.equal(Number.isFinite(digest.windowRemainingSec), true);
    assert.equal(digest.isEligibleForSlashing, false);
  }
});
test('valid inclusive endpoints and zero-length windows stay compatible', () => {
  assert.equal(isWithinChallengeWindow(make(), 1000), true);
  assert.equal(isWithinChallengeWindow(make(), 1060), true);
  assert.equal(isWithinChallengeWindow(make(), 1061), false);
  assert.equal(
    isWithinChallengeWindow({ ...make(), challengeWindowSeconds: 0 }, 1000),
    true
  );
});
test('future-dated claims report no remaining countdown and active claims keep it', () => {
  const nowMs = Date.parse('2026-12-22T00:00:00.000Z');
  const current = Math.floor(nowMs / 1000);
  const originalNow = Date.now;
  Date.now = () => nowMs;
  try {
    const future = { ...make(), createdAtTimestamp: current + 30, challengeWindowSeconds: 60 };
    assert.equal(isWithinChallengeWindow(future, current), false);
    assert.deepEqual(formatDisputeDigest(future), {
      disputeId: 'd',
      windowRemainingSec: 0,
      isEligibleForSlashing: false,
    });

    const active = { ...make(), createdAtTimestamp: current - 10, challengeWindowSeconds: 60 };
    assert.equal(isWithinChallengeWindow(active, current), true);
    assert.deepEqual(formatDisputeDigest(active), {
      disputeId: 'd',
      windowRemainingSec: 50,
      isEligibleForSlashing: true,
    });
  } finally {
    Date.now = originalNow;
  }
});
