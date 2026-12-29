import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateBondTier,
  createAgentBond,
  initiateUnbonding,
  slashBond,
  MIN_BOND_AMOUNT_WEI,
} from '../src/lib/agent-bonding-escrow.js';

const AGENT = `0x${'12'.repeat(20)}` as `0x${string}`;
const BENEFICIARY = `0x${'ab'.repeat(20)}` as `0x${string}`;
const EVIDENCE = `0x${'cd'.repeat(32)}` as `0x${string}`;
const START = 1_000;

test('slash clearing all unbonding balance returns a healthy bond to active', () => {
  const bond = createAgentBond({ agentAddress: AGENT, depositWei: MIN_BOND_AMOUNT_WEI * 10n, timestamp: START });
  const unbonding = initiateUnbonding(bond, MIN_BOND_AMOUNT_WEI * 2n, 3600, START);
  assert.equal(unbonding.status, 'unbonding');

  // 20% of 100 units slashes the entire 20-unit unbonding balance, leaving 80 units staked.
  const { updatedBond } = slashBond(unbonding, 2000, BENEFICIARY, 'sla_breach', EVIDENCE, START + 1);

  assert.equal(updatedBond.stakedAmountWei, MIN_BOND_AMOUNT_WEI * 8n);
  assert.equal(updatedBond.unbondingAmountWei, 0n);
  assert.equal(updatedBond.status, 'active');
  assert.equal(updatedBond.unbondingCooldownDeadline, null);
  const tier = calculateBondTier(updatedBond);
  assert.equal(tier.tierName, 'bronze');
  assert.ok(tier.maxConcurrentTasks > 0);
});

test('slash leaving part of the unbonding balance keeps the cooldown and unbonding status', () => {
  const bond = createAgentBond({ agentAddress: AGENT, depositWei: MIN_BOND_AMOUNT_WEI * 10n, timestamp: START });
  const unbonding = initiateUnbonding(bond, MIN_BOND_AMOUNT_WEI * 2n, 3600, START);
  const deadline = unbonding.unbondingCooldownDeadline;

  const { updatedBond } = slashBond(unbonding, 1000, BENEFICIARY, 'sla_breach', EVIDENCE, START + 1);

  assert.equal(updatedBond.status, 'unbonding');
  assert.equal(updatedBond.unbondingAmountWei, MIN_BOND_AMOUNT_WEI);
  assert.equal(updatedBond.unbondingCooldownDeadline, deadline);
});

test('slash clearing all unbonding balance still marks a bond slashed when stake falls below minimum', () => {
  const bond = createAgentBond({ agentAddress: AGENT, depositWei: MIN_BOND_AMOUNT_WEI * 2n, timestamp: START });
  const unbonding = initiateUnbonding(bond, MIN_BOND_AMOUNT_WEI * 3n / 2n, 3600, START);

  const { updatedBond } = slashBond(unbonding, 7500, BENEFICIARY, 'sla_breach', EVIDENCE, START + 1);

  assert.equal(updatedBond.unbondingAmountWei, 0n);
  assert.equal(updatedBond.stakedAmountWei, MIN_BOND_AMOUNT_WEI / 2n);
  assert.equal(updatedBond.status, 'slashed');
  assert.equal(updatedBond.unbondingCooldownDeadline, null);
});
