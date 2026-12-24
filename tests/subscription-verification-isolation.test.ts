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
  planId: 'isolation-plan',
  provider,
  cadence: 'custom',
  periodDurationMs: 1000,
  baseCostWei: 10n,
  includedUnits: 0,
  overageUnitPriceWei: 2n,
  maxSpendCapWei: 20n,
  title: 'Isolation plan',
  createdAt: 1000,
};

function subscription() {
  return createSubscription(plan, subscriber, {
    startTimestamp: 1000,
    verifyInitialPayment: () => true,
  });
}

test('initial payment verification cannot rewrite the installed plan terms', () => {
  const sub = createSubscription(plan, subscriber, {
    startTimestamp: 1000,
    verifyInitialPayment: (checked) => {
      checked.planId = 'rewritten';
      checked.provider = '0x3333333333333333333333333333333333333333';
      checked.periodDurationMs = 1;
      checked.baseCostWei = 999n;
      return true;
    },
  });

  assert.equal(sub.planId, plan.planId);
  assert.equal(sub.provider, provider);
  assert.equal(sub.periodSpendWei, 10n);
  assert.equal(sub.currentPeriodEnd, 2000);
  assert.equal(plan.baseCostWei, 10n);
  assert.equal(plan.periodDurationMs, 1000);
});

test('initial payment verification requires a synchronous literal true', () => {
  for (const approval of [1, 'yes', Promise.resolve(true)]) {
    assert.throws(() => createSubscription(plan, subscriber, {
      startTimestamp: 1000,
      verifyInitialPayment: (() => approval) as unknown as () => boolean,
    }), /Verified initial payment required/);
  }
});

test('renewal payment verification cannot change the billed amount or next period', () => {
  const sub = subscription();
  const result = processSubscriptionRenewal(sub, plan, {
    paymentSuccess: true,
    currentTimestamp: 2000,
    secretKey: 'fixture-key',
    verifyPayment: (checked, amountWei) => {
      assert.equal(amountWei, 10n);
      checked.periodSpendWei = 999n;
      checked.periodUnitsConsumed = 42;
      checked.lifetimeSettledWei = 999n;
      checked.currentPeriodEnd = 1;
      return true;
    },
  });

  assert.equal(result.invoice.totalAmountWei, 10n);
  assert.equal(result.invoice.unitsUsed, 0);
  assert.equal(result.invoice.status, 'paid');
  assert.equal(result.updatedSubscription.periodSpendWei, 10n);
  assert.equal(result.updatedSubscription.lifetimeSettledWei, 10n);
  assert.equal(result.updatedSubscription.currentPeriodStart, 2000);
  assert.equal(result.updatedSubscription.currentPeriodEnd, 3000);
  assert.equal(sub.currentPeriodEnd, 2000);
});

test('renewal payment verification requires a synchronous literal true', () => {
  for (const approval of [1, 'yes', Promise.resolve(true)]) {
    assert.throws(() => processSubscriptionRenewal(subscription(), plan, {
      paymentSuccess: true,
      currentTimestamp: 2000,
      verifyPayment: (() => approval) as unknown as () => boolean,
    }), /Payment verification required/);
  }
});
