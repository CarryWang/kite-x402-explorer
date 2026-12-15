import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
import {
  createSubscription,
  recordSubscriptionUsage,
  pauseSubscription,
  resumeSubscription,
  getSubscriptionSummary,
} from '../src/lib/micro-subscription-manager.js';
const plan = () => ({
  planId: 'p',
  provider: A,
  cadence: 'custom' as const,
  periodDurationMs: 1000,
  baseCostWei: 0n,
  includedUnits: 10,
  overageUnitPriceWei: 1n,
  maxSpendCapWei: 100n,
  title: 'plan',
  createdAt: 1000,
});
test('the renewal deadline cannot simultaneously allow usage and active resume', () => {
  const p = plan();
  const sub = createSubscription(p, B, { startTimestamp: 1000 });
  assert.equal(getSubscriptionSummary(sub, p, 2000).isRenewalDue, true);
  assert.equal(recordSubscriptionUsage(sub, p, 1, 2000).approved, false);
  assert.equal(sub.periodUnitsConsumed, 0);
  assert.equal(
    resumeSubscription(pauseSubscription(sub), 2000).status,
    'expired'
  );
});
test('invalid billing clocks and unsafe durations are rejected without consuming quota', () => {
  const p = plan();
  const sub = createSubscription(p, B, { startTimestamp: 1000 });
  assert.throws(() => recordSubscriptionUsage(sub, p, 1, NaN));
  assert.equal(sub.periodUnitsConsumed, 0);
  assert.throws(() =>
    createSubscription({ ...p, periodDurationMs: Infinity }, B)
  );
  assert.throws(() =>
    createSubscription(p, B, { startTimestamp: Number.MAX_SAFE_INTEGER })
  );
});
test('the final in-period millisecond still authorizes normal usage', () => {
  const p = plan();
  const sub = createSubscription(p, B, { startTimestamp: 1000 });
  assert.equal(recordSubscriptionUsage(sub, p, 1, 1999).approved, true);
  assert.equal(
    resumeSubscription(pauseSubscription(sub), 1999).status,
    'active'
  );
});
