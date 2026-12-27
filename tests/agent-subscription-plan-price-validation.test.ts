import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentSubscriptionManager } from '../src/lib/agent-subscription-manager.js';

test('registerPlan rejects non-bigint or non-positive prices before storing the plan', () => {
  const manager = new AgentSubscriptionManager(() => true);
  for (const priceAtomic of [10, '10', true, null, undefined, 0n, -1n]) {
    assert.throws(
      () => manager.registerPlan('p', 'Plan', priceAtomic as never, 'DAILY', 2),
      /Invalid subscription plan/
    );
    assert.throws(() => manager.subscribe('Agent', 'Provider', 'p', 'tx1'), /not found/);
  }
  const plan = manager.registerPlan('p', 'Plan', 10n, 'DAILY', 2);
  assert.equal(plan.priceAtomic, 10n);
});
