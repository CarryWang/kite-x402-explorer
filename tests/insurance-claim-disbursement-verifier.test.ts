import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInsurancePolicy,
  submitInsuranceClaim,
  disburseInsuranceClaim,
} from '../src/lib/agent-collateral-insurance.js';

const BUYER = `0x${'11'.repeat(20)}` as const;
const PROVIDER = `0x${'22'.repeat(20)}` as const;
const EVIDENCE_HASH = `0x${'ab'.repeat(32)}` as const;

function activePolicy() {
  return createInsurancePolicy(
    {
      buyerAgent: BUYER,
      providerAgent: PROVIDER,
      targetServiceUrl: 'https://service.example',
      insuredAmountWei: 100n,
      coverageDurationSeconds: 3600,
      timestamp: 1000,
      purchaseNonce: 1n,
    },
    () => true,
  );
}

function pendingClaim() {
  return submitInsuranceClaim(
    activePolicy(),
    {
      claimant: BUYER,
      evidenceHash: EVIDENCE_HASH,
      failureStatusCode: 503,
      timestamp: 2000,
    },
    () => true,
  );
}

// JavaScript callers can return any truthy value despite the boolean signature.
const runtimeVerifier = (result: unknown) => (() => result) as () => boolean;
const nonBooleanResults: [string, unknown][] = [
  ['positive number', 1],
  ['text', 'approved'],
  ['object', { approved: false }],
  ['array', []],
  ['boxed false', new Boolean(false)],
  ['fulfilled true Promise', Promise.resolve(true)],
  ['fulfilled false Promise', Promise.resolve(false)],
];

test('nonboolean claimant approvals cannot submit an insurance claim', () => {
  const results = nonBooleanResults.map(([label, value]) => {
    let calls = 0;
    let error: unknown;
    try {
      submitInsuranceClaim(
        activePolicy(),
        {
          claimant: BUYER,
          evidenceHash: EVIDENCE_HASH,
          failureStatusCode: 503,
          timestamp: 2000,
        },
        () => {
          calls++;
          return runtimeVerifier(value)();
        },
      );
    } catch (caught) {
      error = caught;
    }
    return {
      label,
      rejected: error instanceof Error && /verified claimant/i.test(error.message),
      calls,
    };
  });
  assert.deepEqual(
    results,
    nonBooleanResults.map(([label]) => ({ label, rejected: true, calls: 1 })),
  );
});

test('nonboolean disbursement approvals cannot pay out an insurance claim', () => {
  const results = nonBooleanResults.map(([label, value]) => {
    const { claim, policy } = pendingClaim();
    let calls = 0;
    let error: unknown;
    try {
      disburseInsuranceClaim(claim, policy, 3000, () => {
        calls++;
        return runtimeVerifier(value)();
      });
    } catch (caught) {
      error = caught;
    }
    return {
      label,
      rejected: error instanceof Error && /verified adjudication/i.test(error.message),
      calls,
    };
  });
  assert.deepEqual(
    results,
    nonBooleanResults.map(([label]) => ({ label, rejected: true, calls: 1 })),
  );
});

test('literal true verifiers still allow claims and disbursements', () => {
  const { claim, policy } = pendingClaim();
  assert.equal(claim.status, 'pending');
  assert.equal(policy.status, 'claimed');

  const disbursed = disburseInsuranceClaim(claim, policy, 3000, () => true);
  assert.equal(disbursed.status, 'disbursed');
  assert.equal(disbursed.disbursedAmountWei, 100n);
  assert.equal(disbursed.adjudicatedAt, 3000);
});
