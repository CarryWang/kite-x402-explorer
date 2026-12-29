import test from 'node:test';
import assert from 'node:assert/strict';

const BUYER = `0x${'11'.repeat(20)}` as const;
const PROVIDER = `0x${'22'.repeat(20)}` as const;

import {
  createInsurancePolicy,
  submitInsuranceClaim,
  disburseInsuranceClaim,
} from '../src/lib/agent-collateral-insurance.js';

function policy(overrides: { coverageDurationSeconds?: number; timestamp?: number } = {}) {
  return createInsurancePolicy(
    {
      buyerAgent: BUYER,
      providerAgent: PROVIDER,
      targetServiceUrl: 'https://service.example',
      insuredAmountWei: 100n,
      coverageDurationSeconds: overrides.coverageDurationSeconds ?? 60,
      timestamp: overrides.timestamp ?? 1000,
      purchaseNonce: 1n,
    },
    () => true
  );
}

test('claims reject invalid millisecond timestamps before calling the verifier', () => {
  const active = policy({ coverageDurationSeconds: 3600 });
  let verifierCalls = 0;
  for (const timestamp of [NaN, Infinity, -Infinity, -1, 1000.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(
      () => submitInsuranceClaim(active, {
        claimant: BUYER,
        evidenceHash: `0x${'ab'.repeat(32)}`,
        failureStatusCode: 500,
        timestamp,
      }, () => {
        verifierCalls++;
        return true;
      }),
      /Claim timestamp/
    );
  }
  assert.equal(verifierCalls, 0);
});

test('claims cannot predate the policy and expired policies still reject new claims', () => {
  const active = policy({ coverageDurationSeconds: 10, timestamp: 1000 });
  assert.throws(
    () => submitInsuranceClaim(active, {
      claimant: BUYER,
      evidenceHash: `0x${'ab'.repeat(32)}`,
      failureStatusCode: 500,
      timestamp: 999,
    }, () => true),
    /cannot precede policy creation/
  );
  assert.throws(
    () => submitInsuranceClaim(active, {
      claimant: BUYER,
      evidenceHash: `0x${'ab'.repeat(32)}`,
      failureStatusCode: 500,
      timestamp: 1000 + 11_000,
    }, () => true),
    /expired/
  );

  const { claim } = submitInsuranceClaim(active, {
    claimant: BUYER,
    evidenceHash: `0x${'ab'.repeat(32)}`,
    failureStatusCode: 500,
    timestamp: 1000 + 10_000,
  }, () => true);
  assert.equal(claim.createdAt, 11_000);
});

test('disbursement rejects invalid timestamps and times before the claim', () => {
  const active = policy();
  const { claim, policy: claimed } = submitInsuranceClaim(active, {
    claimant: BUYER,
    evidenceHash: `0x${'ab'.repeat(32)}`,
    failureStatusCode: 503,
    timestamp: 2000,
  }, () => true);

  let verifierCalls = 0;
  for (const timestamp of [NaN, Infinity, -1, 2000.5]) {
    assert.throws(
      () => disburseInsuranceClaim(claim, claimed, timestamp, () => {
        verifierCalls++;
        return true;
      }),
      /Disbursement timestamp/
    );
  }
  assert.throws(
    () => disburseInsuranceClaim(claim, claimed, 1999, () => true),
    /cannot precede claim creation/
  );
  assert.equal(verifierCalls, 0);

  const disbursed = disburseInsuranceClaim(claim, claimed, 2000, () => true);
  assert.equal(disbursed.status, 'disbursed');
  assert.equal(disbursed.adjudicatedAt, 2000);
  assert.equal(disbursed.disbursedAmountWei, 100n);
});
