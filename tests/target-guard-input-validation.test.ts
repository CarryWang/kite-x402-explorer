import test from 'node:test';
import assert from 'node:assert/strict';
import { auditX402ChallengeTarget, assertSafeSigningTarget } from '../src/lib/target-guard.js';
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

for (const amount of ['0x10', ' 1 ', '+1', '01', '1.5', '1e3', '-1', 1, null, {}]) {
  test(`malformed amount ${JSON.stringify(amount)} is rejected as INVALID_AMOUNT`, () => {
    const verdict = auditX402ChallengeTarget({ ...challenge(), amount } as unknown as X402AcceptOption);
    assert.equal(verdict.isSafe, false);
    assert.ok(verdict.violations.some((v) => v.code === 'INVALID_AMOUNT'));
  });
}

test('canonical positive decimal amounts retain their existing audit behavior', () => {
  assert.equal(auditX402ChallengeTarget(challenge()).isSafe, true);
  assert.equal(auditX402ChallengeTarget(challenge({ amount: '0' })).isSafe, false);
  assert.equal(auditX402ChallengeTarget(challenge({ amount: '50000000000000000001' })).isSafe, false);
});

test('an array in extra is not accepted as an EIP-712 domain object', () => {
  const verdict = auditX402ChallengeTarget({ ...challenge(), extra: [] } as unknown as X402AcceptOption);
  assert.equal(verdict.isSafe, false);
  assert.ok(verdict.violations.some((v) => v.code === 'TOKEN_DOMAIN_MISMATCH'));
});

test('sandbox signing refuses a non-canonical challenge amount before any signing step', () => {
  assert.throws(
    () => assertSafeSigningTarget(
      { ...challenge(), amount: '0x10' } as unknown as X402AcceptOption,
      recipient,
      'eip155:2368',
      'sandbox',
      'server'
    ),
    /Invalid amount format/
  );
});
