import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
import {
  createAgentBond,
  initiateUnbonding,
  finalizeWithdrawal,
} from '../src/lib/agent-bonding-escrow.js';
const create = () =>
  createAgentBond({
    agentAddress: A,
    depositWei: 10_000_000n,
    timestamp: 1000,
  });

test('non-finite and invalid clocks cannot bypass withdrawal cooldown', () => {
  for (const now of [NaN, Infinity, -1, 1000.5]) {
    const bond = initiateUnbonding(create(), 10_000_000n, 60, 1000);
    assert.throws(() => finalizeWithdrawal(bond, now));
    assert.equal(bond.unbondingAmountWei, 10_000_000n);
  }
});
test('creation and unsafe cooldown deadlines are rejected before publishing state', () => {
  assert.throws(() =>
    createAgentBond({
      agentAddress: A,
      depositWei: 10_000_000n,
      timestamp: NaN,
    })
  );
  assert.throws(() =>
    initiateUnbonding(create(), 10_000_000n, Number.MAX_SAFE_INTEGER, 1000)
  );
});
test('valid clocks preserve the exact cooldown deadline and capital', () => {
  const bond = initiateUnbonding(create(), 10_000_000n, 60, 1000);
  assert.throws(() => finalizeWithdrawal(bond, 60999));
  const result = finalizeWithdrawal(bond, 61000);
  assert.equal(result.withdrawnWei, 10_000_000n);
  assert.equal(result.updatedBond.status, 'withdrawn');
});
