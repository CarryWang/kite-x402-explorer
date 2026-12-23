import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createAgentBond,
  finalizeWithdrawal,
  initiateUnbonding,
} from '../src/lib/agent-bonding-escrow.js';

const A = `0x${'11'.repeat(20)}` as const;
const START = 1000;
const COOLDOWN_SECONDS = 3600;

function unbondingBond() {
  return initiateUnbonding(
    createAgentBond({ agentAddress: A, depositWei: 50_000_000n, timestamp: START }),
    20_000_000n,
    COOLDOWN_SECONDS,
    START,
  );
}

test('finalizeWithdrawal rejects malformed stored cooldown deadlines instead of bypassing the lock', () => {
  const bond = unbondingBond();
  for (const deadline of [NaN, Infinity, -Infinity, -1, 0.5, Number.MAX_SAFE_INTEGER + 1]) {
    const malformed = { ...bond, unbondingCooldownDeadline: deadline };
    assert.throws(
      () => finalizeWithdrawal(malformed, START + 1),
      /deadline/i,
      String(deadline),
    );
    assert.equal(malformed.unbondingAmountWei, 20_000_000n);
    assert.equal(malformed.unbondingCooldownDeadline, deadline);
  }
});

test('a valid cooldown deadline still blocks early withdrawal and releases at the boundary', () => {
  const bond = unbondingBond();
  const deadline = START + COOLDOWN_SECONDS * 1000;

  assert.throws(
    () => finalizeWithdrawal(bond, deadline - 1),
    /cooldown period has not elapsed yet/,
  );

  const result = finalizeWithdrawal(bond, deadline);
  assert.equal(result.withdrawnWei, 20_000_000n);
  assert.equal(result.updatedBond.unbondingAmountWei, 0n);
  assert.equal(result.updatedBond.unbondingCooldownDeadline, null);
  assert.equal(result.updatedBond.status, 'active');
});
