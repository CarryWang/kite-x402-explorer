import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createSessionAllowance,
  authorizeSessionSpend,
  isValidAddress as isSessionAddress,
  type DelegatedAllowanceConfig,
} from '../src/lib/session-allowance-manager.ts';
import {
  createSubscription,
  recordSubscriptionUsage,
  validateSubscriptionPlan,
  isValidAddress as isSubscriptionAddress,
  type SubscriptionPlan,
} from '../src/lib/micro-subscription-manager.ts';

const GRANTER = '0x1111111111111111111111111111111111111111';
const DELEGATE = '0x2222222222222222222222222222222222222222';
const MERCHANT = '0x3333333333333333333333333333333333333333';

const grant = (): DelegatedAllowanceConfig =>
  createSessionAllowance('session', GRANTER, DELEGATE, 100n, 100, 200, [MERCHANT]);

const spend = () => ({
  sessionId: 'session',
  delegateAgent: DELEGATE,
  amountUnits: 10n,
  recipient: MERCHANT,
  timestamp: 150,
});

const plan = (): SubscriptionPlan => ({
  planId: 'plan-daily',
  provider: GRANTER,
  cadence: 'daily',
  periodDurationMs: 86_400_000,
  baseCostWei: 0n,
  includedUnits: 100,
  overageUnitPriceWei: 1n,
  maxSpendCapWei: 1000n,
  title: 'Daily plan',
  createdAt: 0,
});

test('address validators reject values that only coerce to an address string', () => {
  // RegExp.test() stringifies its argument, so [address] used to pass validation
  // and then crash the caller on .toLowerCase().
  const coercible: unknown[] = [
    [GRANTER],
    [DELEGATE],
    { toString: () => GRANTER },
    new String(GRANTER),
    123,
    null,
    undefined,
  ];
  for (const value of coercible) {
    assert.equal(isSessionAddress(value), false, `session validator accepted ${String(value)}`);
    assert.equal(isSubscriptionAddress(value), false, `subscription validator accepted ${String(value)}`);
  }

  assert.equal(isSessionAddress(GRANTER), true);
  assert.equal(isSubscriptionAddress(GRANTER), true);
  // Existing behaviour is unchanged for real strings.
  assert.equal(isSessionAddress('0x' + '0'.repeat(40)), false);
  assert.equal(isSessionAddress('not-an-address'), false);
  assert.equal(isSubscriptionAddress('0x' + '0'.repeat(40)), false);
});

test('a spend request with a wrapped address is rejected instead of throwing', () => {
  const cases: Array<[string, Record<string, unknown>, RegExp]> = [
    ['delegate agent array', { delegateAgent: [DELEGATE] }, /delegate agent does not match/i],
    ['recipient array', { recipient: [MERCHANT] }, /Recipient must be a valid non-zero EVM address/i],
    ['recipient string object', { recipient: { toString: () => MERCHANT } }, /Recipient must be a valid non-zero EVM address/i],
  ];

  for (const [name, overrides, reason] of cases) {
    const allowance = grant();
    let callbacks = 0;
    let result: ReturnType<typeof authorizeSessionSpend> | undefined;
    assert.doesNotThrow(() => {
      result = authorizeSessionSpend(
        allowance,
        { ...spend(), ...overrides } as unknown as Parameters<typeof authorizeSessionSpend>[1],
        {
          currentTimestamp: 150,
          verifyGrant: () => { callbacks++; return true; },
          verifySpend: () => { callbacks++; return true; },
        },
      );
    }, name);
    assert.equal(result?.isAuthorized, false, name);
    assert.match(result?.rejectionReason ?? '', reason, name);
    assert.equal(result?.remainingUnits, 100n, name);
    assert.equal(callbacks, 0, name);
    assert.equal(allowance.spentUnits, 0n, name);
  }
});

test('session creation rejects wrapped granter and delegate addresses with the documented error', () => {
  assert.throws(
    () => createSessionAllowance('session', [GRANTER] as unknown as `0x${string}`, DELEGATE, 100n, 100, 200),
    { name: 'Error', message: /Granter must be a valid non-zero EVM address/ },
  );
  assert.throws(
    () => createSessionAllowance('session', GRANTER, { toString: () => DELEGATE } as unknown as `0x${string}`, 100n, 100, 200),
    { name: 'Error', message: /Delegate agent must be a valid non-zero EVM address/ },
  );
});

test('subscription records and plans reject wrapped addresses instead of throwing', () => {
  assert.throws(
    () => validateSubscriptionPlan({ ...plan(), provider: [GRANTER] as unknown as `0x${string}` }),
    { name: 'Error', message: /Invalid provider address/ },
  );
  assert.throws(
    () => createSubscription(plan(), [MERCHANT] as unknown as `0x${string}`, { startTimestamp: 1000 }),
    { name: 'Error', message: /Invalid subscriber address/ },
  );

  // A persisted record whose subscriber was wrapped in an array must be rejected as
  // invalid state rather than crashing on subscriber.toLowerCase().
  const stored = createSubscription(plan(), MERCHANT, { startTimestamp: 1000 });
  assert.throws(
    () => recordSubscriptionUsage(
      { ...stored, subscriber: [MERCHANT] as unknown as `0x${string}` },
      plan(),
      1,
      2000,
    ),
    { name: 'Error', message: /Invalid subscription state/ },
  );
});

test('valid addresses still authorize a spend and record subscription usage', () => {
  const allowance = grant();
  const result = authorizeSessionSpend(allowance, spend(), {
    currentTimestamp: 150,
    verifyGrant: () => true,
    verifySpend: () => true,
  });
  assert.equal(result.isAuthorized, true);
  assert.equal(result.remainingUnits, 90n);
  assert.equal(allowance.spentUnits, 10n);

  const subscription = createSubscription(plan(), MERCHANT, { startTimestamp: 1000 });
  const usage = recordSubscriptionUsage(subscription, plan(), 5, 2000);
  assert.equal(usage.approved, true);
  assert.equal(subscription.periodUnitsConsumed, 5);
});
