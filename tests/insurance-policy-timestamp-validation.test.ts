import test from 'node:test';
import assert from 'node:assert/strict';
import { createInsurancePolicy } from '../src/lib/agent-collateral-insurance.js';

const BUYER = `0x${'11'.repeat(20)}` as const;
const PROVIDER = `0x${'22'.repeat(20)}` as const;

function createPolicy(timestamp: number, verifyPremiumPayment = () => true) {
  return createInsurancePolicy({
    buyerAgent: BUYER,
    providerAgent: PROVIDER,
    targetServiceUrl: 'https://service.example',
    insuredAmountWei: 100n,
    coverageDurationSeconds: 60,
    purchaseNonce: 1n,
    timestamp,
  }, verifyPremiumPayment);
}

test('policy creation rejects invalid or negative timestamps before verifying payment', () => {
  let verifierCalls = 0;
  for (const timestamp of [NaN, Infinity, -Infinity, -1, -500, 1000.5, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(
      () => createPolicy(timestamp, () => {
        verifierCalls++;
        return true;
      }),
      /Invalid policy time or coverage duration/,
    );
  }
  assert.equal(verifierCalls, 0);
});

test('policy creation accepts epoch zero and keeps the millisecond deadline', () => {
  const policy = createPolicy(0);
  assert.equal(policy.createdAt, 0);
  assert.equal(policy.coverageDeadline, 60_000);
});
