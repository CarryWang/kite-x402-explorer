import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
const C = `0x${'33'.repeat(20)}` as const;
const D = `0x${'44'.repeat(20)}` as const;
import {
  createSessionAllowance,
  authorizeSessionSpend,
  hashSpendReceipt,
} from '../src/lib/session-allowance-manager.js';
const grant = () => createSessionAllowance('session', A, B, 100n, 0, 1000, [C]);
const request = () => ({
  sessionId: 'session',
  delegateAgent: B,
  amountUnits: 10n,
  recipient: C,
  timestamp: 100,
});
test('grant and spend verifiers receive isolated authorization tuples', () => {
  const allowance = grant();
  const result = authorizeSessionSpend(allowance, request(), {
    currentTimestamp: 100,
    verifyGrant: (checked) => {
      checked.totalAllowanceUnits = 1000n;
      return true;
    },
    verifySpend: (_checked, spend) => {
      spend.amountUnits = 90n;
      spend.recipient = D;
      return true;
    },
  });
  assert.equal(result.isAuthorized, true);
  assert.equal(result.remainingUnits, 90n);
  assert.equal(result.receiptHash, hashSpendReceipt('session', 10n, C, 100));
  assert.equal(allowance.totalAllowanceUnits, 100n);
  assert.equal(allowance.spentUnits, 10n);
});
test('a live grant changed during verification is rejected before consuming its balance', () => {
  const allowance = grant();
  const spend = request();
  const result = authorizeSessionSpend(allowance, spend, {
    currentTimestamp: 100,
    verifyGrant: () => true,
    verifySpend: () => {
      allowance.totalAllowanceUnits = 1000n;
      spend.amountUnits = 200n;
      return true;
    },
  });
  assert.equal(result.isAuthorized, false);
  assert.equal(allowance.spentUnits, 0n);
});
test('ordinary sequential approvals still consume the same shared grant', () => {
  const allowance = grant();
  const policy = {
    currentTimestamp: 100,
    verifyGrant: () => true,
    verifySpend: () => true,
  };
  assert.equal(
    authorizeSessionSpend(allowance, request(), policy).isAuthorized,
    true
  );
  assert.equal(
    authorizeSessionSpend(allowance, request(), policy).remainingUnits,
    80n
  );
  assert.equal(allowance.spentUnits, 20n);
});
