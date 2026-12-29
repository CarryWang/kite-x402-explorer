import assert from 'node:assert/strict';
import test from 'node:test';
import {
  type SubscriptionPlan,
  createSubscription,
  recordSubscriptionUsage,
  validateSubscriptionPlan,
} from '../src/lib/micro-subscription-manager.ts';

const provider = '0x1111111111111111111111111111111111111111' as const;
const subscriber = '0x2222222222222222222222222222222222222222' as const;
const startTime = 1_700_000_000_000;

function samplePlan(overrides?: Partial<SubscriptionPlan>): SubscriptionPlan {
  return {
    planId: 'plan_units',
    provider,
    cadence: 'custom',
    periodDurationMs: 60_000,
    baseCostWei: 10n,
    includedUnits: 100,
    overageUnitPriceWei: 2n,
    maxSpendCapWei: 1000n,
    title: 'Units plan',
    createdAt: startTime,
    ...overrides,
  };
}

function activeSubscription(plan: SubscriptionPlan, options?: Parameters<typeof createSubscription>[2]) {
  return createSubscription(plan, subscriber, {
    startTimestamp: startTime,
    verifyInitialPayment: () => true,
    ...options,
  });
}

test('subscription plans reject non-safe or fractional included unit quotas', () => {
  for (const includedUnits of [Number.NaN, Number.POSITIVE_INFINITY, 1.5, -1, 2 ** 53]) {
    assert.throws(
      () => validateSubscriptionPlan(samplePlan({ includedUnits })),
      /included units must be a non-negative safe integer/i
    );
  }
});

test('subscription creation rejects invalid renewal retry limits', () => {
  const plan = samplePlan();
  for (const maxRetryAttempts of [Number.NaN, Number.POSITIVE_INFINITY, 1.5, 0, -1]) {
    assert.throws(
      () => activeSubscription(plan, { maxRetryAttempts }),
      /retry attempts must be a positive safe integer/i
    );
  }
  assert.equal(activeSubscription(plan).maxRetryAttempts, 3);
  assert.equal(activeSubscription(plan, { maxRetryAttempts: 1 }).maxRetryAttempts, 1);
});

test('usage accounting rejects requests whose total units lose safe integer precision', () => {
  const plan = samplePlan({ includedUnits: 0, overageUnitPriceWei: 0n });
  const subscription = activeSubscription(plan);

  assert.equal(
    recordSubscriptionUsage(subscription, plan, Number.MAX_SAFE_INTEGER, startTime + 1).approved,
    true
  );
  const overflow = recordSubscriptionUsage(subscription, plan, 1, startTime + 2);
  assert.equal(overflow.approved, false);
  assert.match(overflow.rejectionReason ?? '', /safe integer range/i);
  assert.equal(subscription.periodUnitsConsumed, Number.MAX_SAFE_INTEGER);

  const nonSafeUnits = recordSubscriptionUsage(subscription, plan, 2 ** 53, startTime + 3);
  assert.equal(nonSafeUnits.approved, false);
  assert.match(nonSafeUnits.rejectionReason ?? '', /strictly positive safe integer/i);
});
