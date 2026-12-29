import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSessionAllowance,
  authorizeSessionSpend,
  type DelegatedAllowanceConfig,
  type SessionSpendRequest,
} from '../src/lib/session-allowance-manager.ts';

const GRANTER = '0x1111111111111111111111111111111111111111' as const;
const DELEGATE = '0x2222222222222222222222222222222222222222' as const;
const MERCHANT = '0x3333333333333333333333333333333333333333' as const;

const grant = (): DelegatedAllowanceConfig =>
  createSessionAllowance('session', GRANTER, DELEGATE, 100n, 100, 200, [MERCHANT]);

const spend = (): SessionSpendRequest => ({
  sessionId: 'session',
  delegateAgent: DELEGATE,
  amountUnits: 10n,
  recipient: MERCHANT,
  timestamp: 150,
});

test('malformed stored allowance records are rejected without throwing or running callbacks', () => {
  const malformed: Array<[string, Partial<Record<keyof DelegatedAllowanceConfig, unknown>>]> = [
    ['non-array allowlist', { allowedRecipients: MERCHANT }],
    ['null allowlist', { allowedRecipients: null }],
    ['allowlist with null entry', { allowedRecipients: [null] }],
    ['allowlist with non-string entry', { allowedRecipients: [42] }],
    ['allowlist with zero address', { allowedRecipients: ['0x' + '0'.repeat(40)] }],
    ['invalid granter address', { granter: 'not-an-address' }],
    ['zero granter address', { granter: '0x' + '0'.repeat(40) }],
    ['non-string delegate', { delegateAgent: null }],
    ['zero delegate address', { delegateAgent: '0x' + '0'.repeat(40) }],
    ['self-delegated stored grant', { delegateAgent: GRANTER }],
    ['non-bigint total', { totalAllowanceUnits: '100' }],
    ['non-bigint spent balance', { spentUnits: 0 }],
  ];

  for (const [name, overrides] of malformed) {
    const allowance = { ...grant(), ...overrides } as DelegatedAllowanceConfig;
    const spentBefore = allowance.spentUnits;
    let callbacks = 0;
    let result: ReturnType<typeof authorizeSessionSpend> | undefined;
    assert.doesNotThrow(() => {
      result = authorizeSessionSpend(allowance, spend(), {
        currentTimestamp: 150,
        verifyGrant: () => { callbacks++; return true; },
        verifySpend: () => { callbacks++; return true; },
      });
    }, name);
    assert.equal(result?.isAuthorized, false, name);
    assert.match(result?.rejectionReason ?? '', /allowance record is malformed/i, name);
    assert.equal(result?.remainingUnits, 0n, name);
    assert.equal(callbacks, 0, name);
    assert.equal(allowance.spentUnits, spentBefore, name);
  }
});

test('a valid stored allowance still authorizes a spend through both verifiers', () => {
  const allowance = grant();
  const result = authorizeSessionSpend(allowance, spend(), {
    currentTimestamp: 150,
    verifyGrant: () => true,
    verifySpend: () => true,
  });
  assert.equal(result.isAuthorized, true);
  assert.equal(result.remainingUnits, 90n);
  assert.equal(allowance.spentUnits, 10n);
});
