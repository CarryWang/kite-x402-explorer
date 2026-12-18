import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSessionAllowance,
  authorizeSessionSpend,
  type DelegatedAllowanceConfig,
  type SessionSpendRequest,
} from '../src/lib/session-allowance-manager.ts';

const granter = '0x1111111111111111111111111111111111111111' as const;
const delegate = '0x2222222222222222222222222222222222222222' as const;
const merchant = '0x3333333333333333333333333333333333333333' as const;
const policyAt = (currentTimestamp: number) => ({
  verifyGrant: () => true,
  verifySpend: () => true,
  currentTimestamp,
});

const request = (sessionId: string): SessionSpendRequest => ({
  sessionId,
  delegateAgent: delegate,
  amountUnits: 10n,
  recipient: merchant,
  timestamp: 1500,
});

test('session allowance creation rejects non-safe or negative validity timestamps', () => {
  const invalidWindows: Array<[number, number]> = [
    [NaN, 2000],
    [1000, NaN],
    [1000, Infinity],
    [-1, 2000],
    [1000, -1],
    [1000.5, 2000],
    [1000, 2000.5],
  ];
  for (const [validAfter, validBefore] of invalidWindows) {
    assert.throws(
      () => createSessionAllowance('sess_invalid', granter, delegate, 100n, validAfter, validBefore),
      /nonnegative safe integers/i
    );
  }
});

test('a stored allowance with an invalid validity window cannot authorize spends', () => {
  const base: DelegatedAllowanceConfig = {
    sessionId: 'sess_tampered',
    granter,
    delegateAgent: delegate,
    totalAllowanceUnits: 100n,
    spentUnits: 0n,
    validAfter: 1000,
    validBefore: 2000,
    allowedRecipients: [merchant],
    isRevoked: false,
    createdAt: 1000,
  };

  for (const invalidWindow of [
    { validAfter: NaN, validBefore: 2000 },
    { validAfter: 1000, validBefore: Infinity },
    { validAfter: 2000, validBefore: 1000 },
    { validAfter: -1, validBefore: 2000 },
  ]) {
    const allowance = { ...base, ...invalidWindow };
    const result = authorizeSessionSpend(allowance, request('sess_tampered'), policyAt(1500));
    assert.equal(result.isAuthorized, false);
    if (!Number.isNaN(invalidWindow.validAfter)) {
      assert.match(result.rejectionReason ?? '', /validity window is invalid/i);
    }
    assert.equal(allowance.spentUnits, 0n);
  }
});
