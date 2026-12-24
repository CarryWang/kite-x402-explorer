import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSessionAllowance,
  authorizeSessionSpend,
  type DelegatedAllowanceConfig,
  type SessionSpendRequest,
} from '../src/lib/session-allowance-manager.js';

const GRANTER = '0x1111111111111111111111111111111111111111' as const;
const DELEGATE = '0x2222222222222222222222222222222222222222' as const;
const MERCHANT = '0x3333333333333333333333333333333333333333' as const;
const OTHER_MERCHANT = '0x4444444444444444444444444444444444444444' as const;

const grant = (overrides: Partial<DelegatedAllowanceConfig> = {}): DelegatedAllowanceConfig => ({
  ...createSessionAllowance('session', GRANTER, DELEGATE, 100n, 100, 200, [MERCHANT]),
  ...overrides,
});

const spend = (overrides: Partial<SessionSpendRequest> = {}): SessionSpendRequest => ({
  sessionId: 'session',
  delegateAgent: DELEGATE,
  amountUnits: 10n,
  recipient: MERCHANT,
  timestamp: 150,
  ...overrides,
});

test('invalid or over-budget spend requests are rejected before trusted callbacks run', () => {
  const cases: Array<[string, DelegatedAllowanceConfig, SessionSpendRequest, number, RegExp]> = [
    ['over-budget', grant({ spentUnits: 95n }), spend({ amountUnits: 10n }), 150, /exceeds remaining/i],
    ['invalid spent balance', grant({ spentUnits: 101n }), spend({ amountUnits: 1n }), 150, /spent balance is invalid/i],
    ['revoked', grant({ isRevoked: true }), spend(), 150, /revoked/i],
    ['expired', grant(), spend(), 201, /expired/i],
    ['not yet active', grant(), spend(), 99, /not yet active/i],
    ['disallowed recipient', grant(), spend({ recipient: OTHER_MERCHANT }), 150, /allowlist/i],
    ['wrong delegate', grant(), spend({ delegateAgent: OTHER_MERCHANT }), 150, /does not match/i],
    ['zero amount', grant(), spend({ amountUnits: 0n }), 150, /strictly positive/i],
  ];

  for (const [name, allowance, request, now, reason] of cases) {
    const spentBefore = allowance.spentUnits;
    let callbacks = 0;
    const result = authorizeSessionSpend(allowance, request, {
      currentTimestamp: now,
      verifyGrant: () => { callbacks++; return true; },
      verifySpend: () => { callbacks++; return true; },
    });
    assert.equal(result.isAuthorized, false, name);
    assert.match(result.rejectionReason ?? '', reason, name);
    assert.equal(callbacks, 0, `${name} must be rejected before verification callbacks`);
    assert.equal(allowance.spentUnits, spentBefore, name);
  }
});

test('a valid request still requires both verifications before consuming credit', () => {
  const allowance = grant();
  let callbacks = 0;
  const result = authorizeSessionSpend(allowance, spend(), {
    currentTimestamp: 150,
    verifyGrant: () => { callbacks++; return true; },
    verifySpend: () => { callbacks++; return true; },
  });
  assert.equal(result.isAuthorized, true);
  assert.equal(callbacks, 2);
  assert.equal(result.remainingUnits, 90n);
  assert.equal(allowance.spentUnits, 10n);
});
