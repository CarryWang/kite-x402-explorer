import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkTimeoutRefundEligibility,
  createMilestoneTask,
  releaseMilestonePayout,
} from '../src/lib/task-milestone-escrow.ts';

const CLIENT = '0x0000000000000000000000000000000000000001' as const;
const WORKER = '0x0000000000000000000000000000000000000002' as const;
const config = [{ milestoneId: 'one', title: 'One', percentageBps: 10000 }];

function withClock<T>(callback: () => T): T {
  const original = Date.now;
  Date.now = () => 1_000_000;
  try { return callback(); } finally { Date.now = original; }
}

test('milestone release rejects nonfinite vault expiry timestamps instead of treating them as never expired', () => {
  withClock(() => {
    for (const expiryTimestamp of [NaN, Infinity, -Infinity]) {
      const vault = createMilestoneTask('task', CLIENT, WORKER, 100n, config, 60);
      vault.expiryTimestamp = expiryTimestamp;
      assert.throws(
        () => releaseMilestonePayout(vault, 'one'),
        /expiry timestamp/i,
      );
      assert.equal(vault.milestones[0].isCompleted, false);
      assert.equal(vault.releasedWei, 0n);
    }
  });
});

test('refund eligibility rejects invalid clocks and nonfinite vault expiry timestamps', () => {
  withClock(() => {
    const vault = createMilestoneTask('task', CLIENT, WORKER, 100n, config, 60);
    for (const clock of [NaN, Infinity, -1, 1.5]) {
      assert.throws(
        () => checkTimeoutRefundEligibility(vault, clock),
        /clock.*timestamp/i,
      );
    }
    for (const expiryTimestamp of [NaN, Infinity, -Infinity]) {
      assert.throws(
        () => checkTimeoutRefundEligibility({ ...vault, expiryTimestamp }, 1_000_060),
        /expiry timestamp/i,
      );
    }
  });
});

test('finite fractional expiry timestamps created by the public API remain usable', () => {
  withClock(() => {
    const vault = createMilestoneTask('task', CLIENT, WORKER, 100n, config, 0.5);
    assert.equal(vault.expiryTimestamp, 1_000.5);
    assert.equal(checkTimeoutRefundEligibility(vault, 1_000).isEligible, false);
    assert.equal(releaseMilestonePayout(vault, 'one').releasedAmountWei, 100n);
  });
});
