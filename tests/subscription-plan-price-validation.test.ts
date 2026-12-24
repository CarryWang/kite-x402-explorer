import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentSubscriptionManager, type SubscriptionInterval } from '../src/lib/agent-subscription-manager.js';

test('registerPlan only accepts positive bigint prices', () => {
  const prices: unknown[] = [10, '10', Number.NaN, Number.POSITIVE_INFINITY, true, null, undefined];
  for (const priceAtomic of prices) {
    const manager = new AgentSubscriptionManager(() => true);
    assert.throws(
      () => manager.registerPlan('plan-invalid', 'Invalid', priceAtomic as bigint, 'DAILY' as SubscriptionInterval),
      /Invalid subscription plan/,
      `price ${String(priceAtomic)} should be rejected`
    );
  }
});

test('rejected non-bigint prices do not replace a registered plan', () => {
  const manager = new AgentSubscriptionManager(() => true);
  manager.registerPlan('plan-daily', 'Daily', 10n, 'DAILY', 2);
  assert.throws(() => manager.registerPlan('plan-daily', 'Daily', 100 as unknown as bigint, 'DAILY', 2), /Invalid subscription plan/);
  const subscription = manager.subscribe('0xAgentA', '0xProviderB', 'plan-daily', 'tx-existing');
  assert.equal(subscription.priceAtomic, 10n);
  assert.equal(subscription.totalSettledAmountAtomic, 10n);
});
