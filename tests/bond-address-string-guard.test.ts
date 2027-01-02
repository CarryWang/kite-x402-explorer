import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAgentBond,
  slashBond,
  type AgentBondRecord,
} from '../src/lib/agent-bonding-escrow.ts';

const agent = ('0x' + '11'.repeat(20)) as `0x${string}`;
const beneficiary = ('0x' + '22'.repeat(20)) as `0x${string}`;
const evidenceHash = ('0x' + 'ab'.repeat(32)) as `0x${string}`;
const depositWei = 100_000_000n;

function activeBond(): AgentBondRecord {
  return createAgentBond({ agentAddress: agent, depositWei, timestamp: 1_000 });
}

// viem's isAddress() runs RegExp.test(address), which stringifies arrays and
// objects with a toString method, so these non-string values satisfy it.
const nonStringAddresses = [
  ['array', [agent]],
  ['object with toString', { toString: () => agent }],
  ['String object', new String(agent)],
] as const;

for (const [label, value] of nonStringAddresses) {
  test(`createAgentBond rejects a ${label} agent address`, () => {
    assert.throws(
      () => createAgentBond({ agentAddress: value as unknown as `0x${string}`, depositWei, timestamp: 1_000 }),
      /Invalid agent address/,
    );
  });

  test(`slashBond rejects a ${label} beneficiary address`, () => {
    assert.throws(
      () => slashBond(activeBond(), 1_000, value as unknown as `0x${string}`, 'sla_breach', evidenceHash, 2_000),
      /Invalid beneficiary address/,
    );
  });
}

test('lowercase and checksummed string addresses are still accepted', () => {
  const lowercase = createAgentBond({ agentAddress: agent, depositWei, timestamp: 1_000 });
  assert.equal(lowercase.agentAddress, agent);
  const mixed = ('0x' + 'AbCd'.repeat(10)) as `0x${string}`;
  const bond = createAgentBond({ agentAddress: mixed, depositWei, timestamp: 1_000 });
  const { slashEvent, updatedBond } = slashBond(bond, 1_000, beneficiary, 'sla_breach', evidenceHash, 2_000);
  assert.equal(slashEvent.beneficiary, beneficiary);
  assert.equal(updatedBond.status, 'active');
});
