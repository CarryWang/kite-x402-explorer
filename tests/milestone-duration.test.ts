import assert from 'node:assert/strict';
import test from 'node:test';
import { createMilestoneTask, releaseMilestonePayout, checkTimeoutRefundEligibility } from '../src/lib/task-milestone-escrow.ts';

const CLIENT = '0x0000000000000000000000000000000000000001' as const;
const WORKER = '0x0000000000000000000000000000000000000002' as const;
const config = () => [{ milestoneId: 'one', title: 'One', percentageBps: 10000 }];
const vault = (duration?: number) => createMilestoneTask('local', CLIENT, WORKER, 10n, config(), duration);
function withClock<T>(callback: () => T): T {
  const original = Date.now;
  Date.now = () => 1_000_000;
  try { return callback(); } finally { Date.now = original; }
}

for (const duration of [NaN, Infinity, -Infinity]) {
  test(`milestone creation rejects nonfinite duration ${String(duration)}`, () => {
    withClock(() => assert.throws(() => vault(duration), { message: 'Milestone duration must be finite' }));
  });
}

test('invalid duration is rejected before reading caller allocations or the clock', () => {
  const original = Date.now;
  let reads = 0;
  Date.now = () => { reads++; throw new Error('clock must remain unread'); };
  const entry = { milestoneId: 'one', title: 'One', get percentageBps() { reads++; throw new Error('allocation must remain unread'); } };
  try {
    assert.throws(() => createMilestoneTask('local', CLIENT, WORKER, 10n, [entry], NaN), { message: 'Milestone duration must be finite' });
    assert.equal(reads, 0);
  } finally { Date.now = original; }
});

test('untyped durations are rejected without coercing a caller object', () => {
  withClock(() => {
    let conversions = 0;
    const coercible = { valueOf() { conversions++; return 60; }, toString() { conversions++; return '60'; } };
    const errors = ['60', null, new Number(60), coercible].map(duration => {
      try { vault(duration as unknown as number); return null; }
      catch (error) { return (error as Error).message; }
    });
    assert.deepEqual(errors, Array(4).fill('Milestone duration must be finite'));
    assert.equal(conversions, 0);
  });
});

test('default seven-day duration and initial balances remain unchanged', () => {
  withClock(() => {
    const task = vault();
    assert.equal(task.createdAt, 1000);
    assert.equal(task.expiryTimestamp, 1000 + 86400 * 7);
    assert.equal(task.totalDepositWei, 10n);
    assert.equal(task.remainingWei, 10n);
    assert.equal(task.releasedWei, 0n);
    assert.equal(task.status, 'funded');
  });
});

test('existing finite negative zero fractional and large durations retain their values', () => {
  withClock(() => {
    // 不额外发明正整数时限策略；所有原有有限数值保持原来的加法语义。
    for (const duration of [-10, -0, 0, 0.5, 60, Number.MAX_SAFE_INTEGER + 1, Number.MAX_VALUE]) {
      assert.equal(vault(duration).expiryTimestamp, 1000 + duration);
    }
  });
});

test('exact expiry release and later refund retain the existing strict boundary', () => {
  withClock(() => {
    const task = vault(0);
    assert.deepEqual(checkTimeoutRefundEligibility(task, 1000), { isEligible: false, refundableWei: 0n });
    const released = releaseMilestonePayout(task, 'one');
    assert.equal(released.releasedAmountWei, 10n);
    assert.equal(released.vault.status, 'completed');
    assert.equal(released.vault.remainingWei, 0n);
    assert.deepEqual(checkTimeoutRefundEligibility(task, 1001), { isEligible: true, refundableWei: 10n });
    assert.deepEqual(checkTimeoutRefundEligibility(released.vault, 1001), { isEligible: false, refundableWei: 0n });
  });
});

test('existing deposit allocation rounding and deliverable checks remain enforced', () => {
  withClock(() => {
    assert.throws(() => createMilestoneTask('local', CLIENT, WORKER, 0n, config(), NaN), /deposit must be positive/);
    assert.throws(() => createMilestoneTask('local', CLIENT, WORKER, 10n, [{ milestoneId: 'one', title: 'One', percentageBps: 0 }], 60), /basis points/);
    const task = createMilestoneTask('local', CLIENT, WORKER, 3n, [
      { milestoneId: 'one', title: 'One', percentageBps: 5000, deliverableHash: '0xabc' },
      { milestoneId: 'two', title: 'Two', percentageBps: 5000 },
    ], 60);
    assert.deepEqual(task.milestones.map(m => m.payoutWei), [1n, 2n]);
    assert.throws(() => releaseMilestonePayout(task, 'one'), { message: 'Deliverable hash mismatch for milestone one' });
    assert.equal(releaseMilestonePayout(task, 'one', '0xABC').releasedAmountWei, 1n);
  });
});
