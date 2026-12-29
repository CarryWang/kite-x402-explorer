import test from 'node:test';
import assert from 'node:assert/strict';
import { createInsurancePolicy } from '../src/lib/agent-collateral-insurance';

const BUYER = '0x1111111111111111111111111111111111111111' as const;
const PROVIDER = '0x2222222222222222222222222222222222222222' as const;
const URL = 'https://agent-api.kite.ai/v1/infer';

// JavaScript callers can violate the synchronous boolean verifier contract.
const runtimeVerifier = (result: unknown) => (() => result) as () => boolean;
const nonBooleanResults: [string, unknown][] = [
  ['positive number', 1],
  ['text', 'approved'],
  ['object', { approved: false }],
  ['array', []],
  ['boxed false', new Boolean(false)],
  ['fulfilled false Promise', Promise.resolve(false)],
  ['fulfilled true Promise', Promise.resolve(true)],
];

function policyInput() {
  return {
    buyerAgent: BUYER,
    providerAgent: PROVIDER,
    targetServiceUrl: URL,
    insuredAmountWei: 1_000_000n,
    coverageDurationSeconds: 60,
    timestamp: 1000,
    purchaseNonce: 7n,
  };
}

test('nonboolean premium approvals cannot activate an insurance policy', () => {
  const results = nonBooleanResults.map(([label, value]) => {
    let calls = 0;
    let error: unknown;
    try {
      createInsurancePolicy(policyInput(), () => {
        calls++;
        return runtimeVerifier(value)();
      });
    } catch (caught) {
      error = caught;
    }
    return {
      label,
      rejected: error instanceof Error && /premium|verif/i.test(error.message),
      calls,
    };
  });
  assert.deepEqual(
    results,
    nonBooleanResults.map(([label]) => ({ label, rejected: true, calls: 1 })),
  );
});

test('literal true premium approval keeps synchronous policy activation behavior', () => {
  const policy = createInsurancePolicy(policyInput(), () => true);
  assert.equal(policy.status, 'active');
  assert.equal(policy.insuredAmountWei, 1_000_000n);
});
