import test from 'node:test';
import assert from 'node:assert/strict';
import { auditX402ChallengeTarget } from '../src/lib/target-guard.js';
import { KITE_CHAINS } from '../src/types/kite.js';
import type { X402AcceptOption } from '../src/types/x402.js';

const recipient = ('0x' + '22'.repeat(20)) as `0x${string}`;

function challenge(overrides: Partial<X402AcceptOption> = {}): X402AcceptOption {
  return {
    scheme: 'exact',
    network: 'eip155:2368',
    asset: KITE_CHAINS['eip155:2368'].assetAddress,
    amount: '1000',
    payTo: recipient,
    maxTimeoutSeconds: 60,
    ...overrides,
  } as X402AcceptOption;
}

for (const network of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) {
  test(`inherited object key ${JSON.stringify(network)} is rejected as an unknown network`, () => {
    const verdict = auditX402ChallengeTarget(challenge({ network }));
    assert.equal(verdict.isSafe, false);
    assert.ok(verdict.violations.some((v) => v.code === 'UNSUPPORTED_NETWORK'));
    assert.ok(!verdict.violations.some((v) => v.code === 'INVALID_ASSET_CONTRACT'));
  });
}
