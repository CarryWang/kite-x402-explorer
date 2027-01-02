import assert from 'node:assert/strict';
import test from 'node:test';
import { createInsurancePolicy } from '../src/lib/agent-collateral-insurance.ts';

const BUYER = `0x${'11'.repeat(20)}` as const;
const PROVIDER = `0x${'22'.repeat(20)}` as const;

function createPolicy(targetServiceUrl: unknown, verifyPremiumPayment = () => true) {
  return createInsurancePolicy({
    buyerAgent: BUYER,
    providerAgent: PROVIDER,
    targetServiceUrl: targetServiceUrl as string,
    insuredAmountWei: 100n,
    purchaseNonce: 1n,
    timestamp: 1000,
  }, verifyPremiumPayment);
}

test('insurance policies reject non-string and blank target service URLs before verifying payment', () => {
  let verifierCalls = 0;
  for (const targetServiceUrl of ['', '   ', '\n\t', null, undefined, 123, {}, ['https://service.example']]) {
    assert.throws(
      () => createPolicy(targetServiceUrl, () => {
        verifierCalls++;
        return true;
      }),
      /Target service URL must be a non-empty string/,
      `targetServiceUrl ${JSON.stringify(targetServiceUrl)}`,
    );
  }
  assert.equal(verifierCalls, 0);
});

test('insurance policies keep accepting a valid target service URL', () => {
  const policy = createPolicy('https://service.example/v1/infer');
  assert.equal(policy.targetServiceUrl, 'https://service.example/v1/infer');
  assert.equal(policy.status, 'active');
});
