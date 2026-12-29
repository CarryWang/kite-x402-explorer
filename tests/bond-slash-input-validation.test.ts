import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createAgentBond,
  slashBond,
  MIN_BOND_AMOUNT_WEI,
  type AgentBondRecord,
  type SlashReason,
} from '../src/lib/agent-bonding-escrow.js';

const AGENT = '0x1234567890123456789012345678901234567890' as `0x${string}`;
const BENEFICIARY = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd' as `0x${string}`;
const EVIDENCE_HASH = `0x${'ab'.repeat(32)}` as `0x${string}`;

function bond(): AgentBondRecord {
  return createAgentBond({ agentAddress: AGENT, depositWei: MIN_BOND_AMOUNT_WEI * 5n, timestamp: 1000 });
}

test('slashBond rejects evidence hashes that are not 32-byte hex strings', () => {
  const input = bond();
  const invalidHashes = [
    `0x${'zz'.repeat(32)}`,
    `0x${'ab'.repeat(31)}`,
    `0x${'ab'.repeat(32)}00`,
    `ab${'ab'.repeat(32)}`,
    '0x' + ' '.repeat(64),
    null,
    undefined,
  ];
  for (const evidenceHash of invalidHashes) {
    assert.throws(
      () => slashBond(input, 1000, BENEFICIARY, 'sla_breach', evidenceHash as `0x${string}`, 2000),
      /Invalid 32-byte cryptographic evidence hash/,
    );
  }
  assert.equal(input.stakedAmountWei, MIN_BOND_AMOUNT_WEI * 5n);
});

test('slashBond rejects unknown slash reasons at runtime', () => {
  const input = bond();
  for (const reason of ['forged_reason', '', '__proto__']) {
    assert.throws(
      () => slashBond(input, 1000, BENEFICIARY, reason as SlashReason, EVIDENCE_HASH, 2000),
      /Unknown slash reason/,
    );
  }
  assert.equal(input.stakedAmountWei, MIN_BOND_AMOUNT_WEI * 5n);
});

test('slashBond will not mint a slash or negative stake when nothing is slashable', () => {
  const empty: AgentBondRecord = {
    ...bond(),
    stakedAmountWei: 0n,
    unbondingAmountWei: 0n,
    activeLockedWei: 0n,
    status: 'unbonding',
  };
  assert.throws(
    () => slashBond(empty, 1000, BENEFICIARY, 'sla_breach', EVIDENCE_HASH, 2000),
    /no slashable stake/i,
  );
});

test('slashBond accepts mixed-case hexadecimal evidence hashes', () => {
  const mixedCase = `0x${'aB'.repeat(32)}` as `0x${string}`;
  const result = slashBond(bond(), 1000, BENEFICIARY, 'invalid_attestation', mixedCase, 2000);
  assert.equal(result.slashEvent.evidenceHash, mixedCase);
  assert.equal(result.slashEvent.slashedWei, MIN_BOND_AMOUNT_WEI / 2n);
  assert.equal((MIN_BOND_AMOUNT_WEI * 5n * 9n) / 10n, result.updatedBond.stakedAmountWei);
});
