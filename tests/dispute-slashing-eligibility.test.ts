import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateSlashingPayout,
  formatDisputeDigest,
  type OptimisticDisputeClaim,
} from '../src/lib/dispute-arbiter.js';

const PAYER = `0x${'11'.repeat(20)}` as const;
const PAYEE = `0x${'22'.repeat(20)}` as const;
const TX_HASH = `0x${'ab'.repeat(32)}` as const;
const ZERO_ADDRESS = `0x${'00'.repeat(20)}` as const;
const ZERO_TX_HASH = `0x${'00'.repeat(32)}` as const;
const NOW_MS = Date.parse('2026-12-27T09:00:00.000Z');
const NOW_SEC = Math.floor(NOW_MS / 1000);

function makeClaim(overrides: Partial<OptimisticDisputeClaim> = {}): OptimisticDisputeClaim {
  return {
    disputeId: 'disp-001',
    txHash: TX_HASH,
    payer: PAYER,
    payee: PAYEE,
    paymentValueWei: 1_000n,
    challengerBondWei: 100n,
    reason: 'invalid_output_hash',
    createdAtTimestamp: NOW_SEC - 10,
    challengeWindowSeconds: 60,
    status: 'opened',
    ...overrides,
  };
}

function withFixedNow<T>(run: () => T): T {
  const originalNow = Date.now;
  Date.now = () => NOW_MS;
  try {
    return run();
  } finally {
    Date.now = originalNow;
  }
}

test('well-formed active claims remain eligible for slashing with accurate countdown', () => {
  withFixedNow(() => {
    for (const status of ['opened', 'in_challenge_window'] as const) {
      const digest = formatDisputeDigest(makeClaim({ status }));
      assert.deepEqual(digest, {
        disputeId: 'disp-001',
        windowRemainingSec: 50,
        isEligibleForSlashing: true,
      });
    }
  });
});

test('malformed, zero, unbonded, or self-disputed claims are never eligible for slashing', () => {
  withFixedNow(() => {
    const invalidClaims: Array<[string, OptimisticDisputeClaim]> = [
      ['empty disputeId', makeClaim({ disputeId: '   ' })],
      ['zero txHash', makeClaim({ txHash: ZERO_TX_HASH })],
      ['malformed txHash', makeClaim({ txHash: '0x1234' as `0x${string}` })],
      ['zero payer', makeClaim({ payer: ZERO_ADDRESS })],
      ['malformed payer', makeClaim({ payer: 'not-an-address' as `0x${string}` })],
      ['zero payee', makeClaim({ payee: ZERO_ADDRESS })],
      ['malformed payee', makeClaim({ payee: '0x1234' as `0x${string}` })],
      ['self dispute (case-insensitive)', makeClaim({ payer: '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01', payee: '0xabcdef0123456789abcdef0123456789abcdef01' })],
      ['zero paymentValueWei', makeClaim({ paymentValueWei: 0n })],
      ['negative paymentValueWei', makeClaim({ paymentValueWei: -1n })],
      ['zero challengerBondWei', makeClaim({ challengerBondWei: 0n })],
      ['negative challengerBondWei', makeClaim({ challengerBondWei: -10n })],
      ['unknown reason', makeClaim({ reason: 'arbitrary_reason' as OptimisticDisputeClaim['reason'] })],
    ];

    for (const [label, claim] of invalidClaims) {
      const digest = formatDisputeDigest(claim);
      assert.equal(digest.isEligibleForSlashing, false, `${label} must not be eligible`);
    }
  });
});

test('calculateSlashingPayout handles invalid and non-positive values and conserves odd totals', () => {
  const zeroPayout = {
    payerRefundWei: 0n,
    challengerBountyWei: 0n,
    arbiterFeeWei: 0n,
    totalSlashedWei: 0n,
  };
  assert.deepEqual(calculateSlashingPayout(0n), zeroPayout);
  assert.deepEqual(calculateSlashingPayout(-50n), zeroPayout);
  assert.deepEqual(calculateSlashingPayout(Number.NaN as unknown as bigint), zeroPayout);
  assert.deepEqual(calculateSlashingPayout('100' as unknown as bigint), zeroPayout);

  const odd = calculateSlashingPayout(101n);
  assert.equal(odd.totalSlashedWei, 101n);
  assert.equal(odd.payerRefundWei + odd.challengerBountyWei + odd.arbiterFeeWei, odd.totalSlashedWei);
});
