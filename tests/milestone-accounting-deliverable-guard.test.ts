import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkTimeoutRefundEligibility,
  createMilestoneTask,
  releaseMilestonePayout,
  type EscrowVaultStatus,
} from '../src/lib/task-milestone-escrow.ts';

const CLIENT = '0x1111111111111111111111111111111111111111' as const;
const CLIENT_MIXED = '0x1111111111111111111111111111111111111111' as const;
const WORKER = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01' as const;
const WORKER_LOWER = '0xabcdef0123456789abcdef0123456789abcdef01' as const;
const VALID_CONFIG = () => [{ milestoneId: 'm1', title: 'Deliver', percentageBps: 10000 }];

function withClock<T>(callback: () => T): T {
  const original = Date.now;
  Date.now = () => 1_000_000;
  try {
    return callback();
  } finally {
    Date.now = original;
  }
}

test('createMilestoneTask rejects blank taskId, identical parties, and invalid deliverableHash values', () => {
  withClock(() => {
    for (const taskId of ['', '   ', null, undefined, 123]) {
      assert.throws(
        () => createMilestoneTask(taskId as unknown as string, CLIENT, WORKER, 100n, VALID_CONFIG()),
        /task id/i,
      );
    }

    assert.throws(
      () => createMilestoneTask('t1', CLIENT, CLIENT_MIXED, 100n, VALID_CONFIG()),
      /distinct/i,
    );
    assert.throws(
      () => createMilestoneTask('t1', WORKER, WORKER_LOWER, 100n, VALID_CONFIG()),
      /distinct/i,
    );

    for (const deliverableHash of ['', '0x', '0x0', '0x0000', 'deadbeef', 123, null]) {
      assert.throws(
        () =>
          createMilestoneTask('t1', CLIENT, WORKER, 100n, [
            {
              milestoneId: 'm1',
              title: 'Deliver',
              percentageBps: 10000,
              deliverableHash: deliverableHash as unknown as `0x${string}`,
            },
          ]),
        /deliverableHash/i,
        String(deliverableHash),
      );
    }
  });
});

test('releaseMilestonePayout blocks falsy/non-string deliverable hashes and inconsistent vault accounting', () => {
  withClock(() => {
    const hashVault = createMilestoneTask('t-hash', CLIENT, WORKER, 100n, [
      { milestoneId: 'm1', title: 'Deliver', percentageBps: 10000, deliverableHash: '0xAbCd' },
    ], 60);

    for (const badProvided of [123, {}, null, '', '0x0']) {
      assert.throws(
        () => releaseMilestonePayout(hashVault, 'm1', badProvided as unknown as `0x${string}`),
        /deliverable hash mismatch/i,
      );
    }

    const falsyRequired = structuredClone(hashVault);
    falsyRequired.milestones[0].requiredDeliverableHash = '' as unknown as `0x${string}`;
    assert.throws(() => releaseMilestonePayout(falsyRequired, 'm1', '0xAbCd'), /accounting state/i);

    const base = createMilestoneTask('t-acct', CLIENT, WORKER, 100n, [
      { milestoneId: 'm1', title: 'One', percentageBps: 5000 },
      { milestoneId: 'm2', title: 'Two', percentageBps: 5000 },
    ], 60);

    const balanceMismatch = { ...structuredClone(base), remainingWei: 99n };
    assert.throws(() => releaseMilestonePayout(balanceMismatch, 'm1'), /accounting state/i);

    const inflatedPayout = structuredClone(base);
    inflatedPayout.milestones[0].payoutWei = 60n;
    assert.throws(() => releaseMilestonePayout(inflatedPayout, 'm1'), /accounting state/i);

    const negativeRemaining = { ...structuredClone(base), releasedWei: 101n, remainingWei: -1n };
    assert.throws(() => releaseMilestonePayout(negativeRemaining, 'm1'), /accounting state/i);

    const preCompletedFunded = structuredClone(base);
    preCompletedFunded.milestones[0].isCompleted = true;
    assert.throws(() => releaseMilestonePayout(preCompletedFunded, 'm2'), /accounting state/i);

    const releasedMismatch = {
      ...structuredClone(base),
      status: 'in_progress' as EscrowVaultStatus,
      releasedWei: 40n,
      remainingWei: 60n,
    };
    releasedMismatch.milestones[0].isCompleted = true;
    assert.throws(() => releaseMilestonePayout(releasedMismatch, 'm2'), /accounting state/i);
  });
});

test('checkTimeoutRefundEligibility rejects invalid statuses, excludes created vaults, and validates accounting', () => {
  withClock(() => {
    const base = createMilestoneTask('t-refund', CLIENT, WORKER, 100n, VALID_CONFIG(), 60);

    assert.deepEqual(
      checkTimeoutRefundEligibility({ ...base, status: 'created' }, 2000),
      { isEligible: false, refundableWei: 0n },
    );

    assert.throws(
      () => checkTimeoutRefundEligibility({ ...base, status: 'unknown' as EscrowVaultStatus }, 2000),
      /invalid escrow vault status/i,
    );

    assert.throws(
      () => checkTimeoutRefundEligibility({ ...base, remainingWei: 200n }, 2000),
      /accounting state/i,
    );

    assert.deepEqual(
      checkTimeoutRefundEligibility(base, 2000),
      { isEligible: true, refundableWei: 100n },
    );
  });
});

test('dust-rounding milestone with 0n payout transitions funded -> in_progress -> completed cleanly', () => {
  withClock(() => {
    const vault = createMilestoneTask('t-dust', CLIENT, WORKER, 1n, [
      { milestoneId: 'm1', title: 'Setup', percentageBps: 5000 },
      { milestoneId: 'm2', title: 'Final', percentageBps: 5000 },
    ], 60);

    assert.equal(vault.milestones[0].payoutWei, 0n);
    assert.equal(vault.milestones[1].payoutWei, 1n);

    const step1 = releaseMilestonePayout(vault, 'm1');
    assert.equal(step1.releasedAmountWei, 0n);
    assert.equal(step1.vault.status, 'in_progress');
    assert.equal(step1.vault.releasedWei, 0n);
    assert.equal(step1.vault.remainingWei, 1n);

    const step2 = releaseMilestonePayout(step1.vault, 'm2');
    assert.equal(step2.releasedAmountWei, 1n);
    assert.equal(step2.vault.status, 'completed');
    assert.equal(step2.vault.releasedWei, 1n);
    assert.equal(step2.vault.remainingWei, 0n);
  });
});
