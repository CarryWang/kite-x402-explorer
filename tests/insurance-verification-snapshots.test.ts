import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
const D = `0x${'44'.repeat(20)}` as const;
import {
  createInsurancePolicy,
  submitInsuranceClaim,
  disburseInsuranceClaim,
} from '../src/lib/agent-collateral-insurance.js';
const make = () => ({
  buyerAgent: A,
  providerAgent: B,
  targetServiceUrl: 'https://service.example',
  insuredAmountWei: 100n,
  providerReputationScore: 500,
  timestamp: 1000,
  purchaseNonce: 1n,
});
test('premium verification cannot install unverified coverage terms', () => {
  const policy = createInsurancePolicy(make(), (checked) => {
    checked.insuredAmountWei = 999n;
    return true;
  });
  assert.equal(policy.insuredAmountWei, 100n);
  assert.equal(policy.premiumPaidWei, 2n);
});
test('disbursement is bounded by the policy and claim the verifier received', () => {
  const policy = createInsurancePolicy(make(), () => true);
  const submitted = submitInsuranceClaim(
    policy,
    {
      claimant: A,
      evidenceHash: `0x${'ab'.repeat(32)}`,
      failureStatusCode: 503,
      timestamp: 1001,
    },
    () => true
  );
  const result = disburseInsuranceClaim(
    submitted.claim,
    submitted.policy,
    1002,
    (claim, checked) => {
      checked.insuredAmountWei = 999n;
      claim.claimant = D;
      return true;
    }
  );
  assert.equal(result.disbursedAmountWei, 100n);
  assert.equal(result.claimant, A);
  assert.equal(submitted.policy.insuredAmountWei, 100n);
});
