import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSubscription,
  processSubscriptionRenewal,
  disputeRenewalInvoice,
  cancelSubscription,
  pauseSubscription,
  resumeSubscription,
  type SubscriptionPlan,
} from '../src/lib/micro-subscription-manager.js';

const provider = `0x${'11'.repeat(20)}` as const;
const subscriberA = `0x${'22'.repeat(20)}` as const;
const subscriberB = `0x${'33'.repeat(20)}` as const;

const plan: SubscriptionPlan = {
  planId: 'plan-dispute-binding',
  provider,
  cadence: 'custom',
  periodDurationMs: 1000,
  baseCostWei: 10n,
  includedUnits: 10,
  overageUnitPriceWei: 1n,
  maxSpendCapWei: 100n,
  title: 'Dispute binding plan',
  createdAt: 1000,
};

function create(subscriber: `0x${string}`) {
  return createSubscription(plan, subscriber, {
    startTimestamp: 1000,
    verifyInitialPayment: () => true,
  });
}

function failedInvoiceFor(subscription: ReturnType<typeof create>) {
  return processSubscriptionRenewal(subscription, plan, {
    paymentSuccess: false,
    currentTimestamp: subscription.currentPeriodEnd,
  }).invoice;
}

test('a renewal invoice cannot pause a different subscription', () => {
  const first = create(subscriberA);
  const second = create(subscriberB);
  const invoice = failedInvoiceFor(first);

  assert.throws(
    () => disputeRenewalInvoice(invoice, second, 'Billing mismatch'),
    /subscription|mismatch|belong/i
  );
  assert.equal(second.status, 'active');
  assert.equal(invoice.status, 'failed');
});

test('disputing an invoice cannot reopen terminal subscriptions', () => {
  const active = create(subscriberA);
  const invoice = failedInvoiceFor(active);
  const cancelled = cancelSubscription(active);
  const expired = resumeSubscription(pauseSubscription(active), active.currentPeriodEnd);
  assert.equal(expired.status, 'expired');

  for (const terminal of [cancelled, expired]) {
    assert.throws(
      () => disputeRenewalInvoice(invoice, terminal, 'Billing mismatch'),
      /cancelled|expired|terminal|state/i
    );
    assert.equal(terminal.status, terminal === cancelled ? 'cancelled' : 'expired');
  }
});
