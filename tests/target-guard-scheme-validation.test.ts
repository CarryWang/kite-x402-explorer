import assert from 'node:assert/strict';
import test from 'node:test';
import { auditX402ChallengeTarget, assertSafeSigningTarget } from '../src/lib/target-guard.js';
import { KITE_CHAINS } from '../src/types/kite.js';
import type { X402AcceptOption } from '../src/types/x402.js';

const recipient = '0x2222222222222222222222222222222222222222' as const;

function challenge(overrides: Record<string, unknown> = {}): X402AcceptOption {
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

test('target guard reports unsupported schemes as unsafe and blocks signing', () => {
  for (const scheme of ['upto', 'EXACT', undefined, 42]) {
    const accept = challenge({ scheme });
    const verdict = auditX402ChallengeTarget(accept);
    assert.equal(verdict.isSafe, false, JSON.stringify({ scheme }));
    const violation = verdict.violations.find((item) => item.code === 'UNSUPPORTED_SCHEME');
    assert.ok(violation);
    assert.equal(violation.severity, 'HIGH');
    assert.throws(
      () => assertSafeSigningTarget(accept, recipient, 'eip155:2368', 'sandbox', 'server'),
      /payment scheme/i,
    );
  }
});

test('exact scheme remains accepted by the target guard and signer', () => {
  const accept = challenge();
  assert.equal(auditX402ChallengeTarget(accept).isSafe, true);
  assert.doesNotThrow(() =>
    assertSafeSigningTarget(accept, recipient, 'eip155:2368', 'sandbox', 'server')
  );
});
