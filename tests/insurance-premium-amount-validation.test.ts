import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateInsurancePremium,
  createInsurancePolicy,
} from '../src/lib/agent-collateral-insurance.js';

const BUYER = '0x1111111111111111111111111111111111111111' as const;
const PROVIDER = '0x2222222222222222222222222222222222222222' as const;

test('calculateInsurancePremium rejects missing or non-bigint insured amounts without a raw TypeError', () => {
  for (const insuredAmountWei of [100, '100', 0, null, undefined, {}, []]) {
    assert.throws(
      () => calculateInsurancePremium({ insuredAmountWei: insuredAmountWei as unknown as bigint }),
      /Insured amount must be a positive bigint/,
    );
  }
  assert.throws(
    () => calculateInsurancePremium(null as unknown as Parameters<typeof calculateInsurancePremium>[0]),
    /Insured amount must be a positive bigint/,
  );
});

test('calculateInsurancePremium keeps rejecting zero and negative bigint amounts', () => {
  for (const insuredAmountWei of [0n, -1n, -100_000_000n]) {
    assert.throws(
      () => calculateInsurancePremium({ insuredAmountWei }),
      /Insured amount must be a positive bigint/,
    );
  }
});

test('createInsurancePolicy rejects non-bigint amounts before calling the premium verifier', () => {
  let verified = false;
  assert.throws(
    () => createInsurancePolicy({
      buyerAgent: BUYER,
      providerAgent: PROVIDER,
      targetServiceUrl: 'https://agent-api.kite.ai/v1/infer',
      insuredAmountWei: 1_000_000 as unknown as bigint,
      timestamp: 1000,
    }, () => {
      verified = true;
      return true;
    }),
    /Insured amount must be a positive bigint/,
  );
  assert.equal(verified, false);
});
