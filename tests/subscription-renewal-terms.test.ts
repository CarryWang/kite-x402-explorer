import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSubscription,
  processSubscriptionRenewal,
  type SubscriptionPlan,
} from '../src/lib/micro-subscription-manager.js';

const provider = '0x1111111111111111111111111111111111111111' as const;
const subscriber = '0x2222222222222222222222222222222222222222' as const;

const plan: SubscriptionPlan = {
  planId: 'renewal-terms-plan',
  provider,
  cadence: 'custom',
  periodDurationMs: 1000,
  baseCostWei: 10n,
  includedUnits: 10,
  overageUnitPriceWei: 2n,
  maxSpendCapWei: 20n,
  title: 'Renewal terms plan',
  createdAt: 1000,
};

function createActiveSubscription(startTimestamp = 1000) {
  return createSubscription(plan, subscriber, {
    startTimestamp,
    verifyInitialPayment: () => true,
  });
}

test('renewal rejects invalid replacement plan terms before payment verification', () => {
  const invalidPlans: SubscriptionPlan[] = [
    { ...plan, periodDurationMs: -1000 },
    { ...plan, periodDurationMs: 0 },
    { ...plan, periodDurationMs: 500.5 },
    { ...plan, periodDurationMs: Number.POSITIVE_INFINITY },
    { ...plan, periodDurationMs: Number.MAX_SAFE_INTEGER + 1 },
    { ...plan, baseCostWei: -1n },
    { ...plan, maxSpendCapWei: 5n },
    { ...plan, includedUnits: 1.5 },
    { ...plan, overageUnitPriceWei: -1n },
  ];

  for (const invalidPlan of invalidPlans) {
    const subscription = createActiveSubscription();
    const before = { ...subscription };
    let verifications = 0;

    assert.throws(
      () => processSubscriptionRenewal(subscription, invalidPlan, {
        paymentSuccess: true,
        currentTimestamp: subscription.currentPeriodEnd,
        verifyPayment: () => {
          verifications++;
          return true;
        },
      }),
      /subscription plan|period duration|base plan cost|maximum spend cap|included units|overage unit price|maximum period/i,
      JSON.stringify(invalidPlan, (_key, value) => typeof value === 'bigint' ? value.toString() : value),
    );
    assert.equal(verifications, 0, 'payment verification must not run for invalid plan terms');
    assert.deepEqual(subscription, before);
  }
});

test('renewal with valid matching plan terms still advances the billing period', () => {
  const subscription = createActiveSubscription();
  const { updatedSubscription, invoice } = processSubscriptionRenewal(subscription, plan, {
    paymentSuccess: true,
    currentTimestamp: subscription.currentPeriodEnd,
    verifyPayment: () => true,
  });

  assert.equal(invoice.status, 'paid');
  assert.equal(updatedSubscription.currentPeriodStart, subscription.currentPeriodEnd);
  assert.equal(updatedSubscription.currentPeriodEnd, subscription.currentPeriodEnd + plan.periodDurationMs);
  assert.equal(updatedSubscription.periodSpendWei, plan.baseCostWei);
});
