import test from 'node:test';
import assert from 'node:assert/strict';
import {
  consumeCredit,
  evaluateAgentCreditLine,
  settleCreditDebt,
  type CreditLineProfile,
  type ZKReputationProof,
} from '../src/lib/zk-reputation-credit.js';

const address = '0x1111111111111111111111111111111111111111' as const;

function profile(overrides: Partial<CreditLineProfile> = {}): CreditLineProfile {
  return {
    agentAddress: address,
    tier: 'gold',
    maxCreditLimitWei: 100n,
    utilizedCreditWei: 20n,
    availableCreditWei: 80n,
    isEligibleForPostSettlement: true,
    expiresAtTimestamp: 1000,
    ...overrides,
  };
}

function proof(overrides: Partial<ZKReputationProof> = {}): ZKReputationProof {
  return {
    agentAddress: address,
    reputationScore: 500,
    nullifierHash: `0x${'11'.repeat(32)}`,
    attestationDigest: `0x${'22'.repeat(32)}`,
    issuedAtTimestamp: 10,
    expiresAtTimestamp: 100,
    ...overrides,
  };
}

function assertRejectedAccounting(candidate: CreditLineProfile, amountWei: bigint): void {
  assert.throws(() => consumeCredit(candidate, amountWei), /accounting|inconsistent/i);
  assert.throws(() => settleCreditDebt(candidate, amountWei), /accounting|inconsistent/i);
}

function assertUnverified(
  candidate: ZKReputationProof,
  currentTimestamp: number,
  verifyAttestation: () => boolean,
): void {
  const result = evaluateAgentCreditLine(candidate, { currentTimestamp, verifyAttestation });
  assert.equal(result.tier, 'unverified');
  assert.equal(result.maxCreditLimitWei, 0n);
}

test('an inflated available balance cannot authorize credit above the approved limit', () => {
  const stale = profile({ availableCreditWei: 200n });
  assert.throws(() => consumeCredit(stale, 150n), /accounting|inconsistent/i);
});

test('negative or mismatched ledger fields are rejected before draws and settlements', () => {
  for (const invalid of [
    profile({ utilizedCreditWei: -1n, availableCreditWei: 101n }),
    profile({ maxCreditLimitWei: 100n, utilizedCreditWei: 0n, availableCreditWei: 99n }),
    profile({ availableCreditWei: -1n }),
  ]) {
    assertRejectedAccounting(invalid, 10n);
  }
});

test('proof clocks must be nonnegative whole seconds', () => {
  let verified = 0;
  const verifyAttestation = () => {
    verified++;
    return true;
  };
  for (const [candidate, now] of [
    [proof({ issuedAtTimestamp: -1 }), 50],
    [proof({ expiresAtTimestamp: -1, issuedAtTimestamp: -2 }), -1],
    [proof(), 50.5],
    [proof(), -1],
  ] as const) {
    assertUnverified(candidate, now, verifyAttestation);
  }
  assert.equal(verified, 0);
});

test('valid proof windows and closed credit accounting still grant and consume credit', () => {
  const realNow = Date.now;
  Date.now = () => 50_000;
  try {
    const evaluated = evaluateAgentCreditLine(proof({ reputationScore: 700 }), { currentTimestamp: 50, verifyAttestation: () => true });
    assert.equal(evaluated.tier, 'silver');
    const drawn = consumeCredit(evaluated, 50_000_000_000_000_000n);
    assert.equal(drawn.availableCreditWei + drawn.utilizedCreditWei, evaluated.maxCreditLimitWei);
    assert.equal(consumeCredit(drawn, 0n), drawn);
  } finally {
    Date.now = realNow;
  }
});
