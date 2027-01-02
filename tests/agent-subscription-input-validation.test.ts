import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentSubscriptionManager } from '../src/lib/agent-subscription-manager.js';

test('registerPlan rejects blank or non-string plan identifiers and names', () => {
  for (const planId of ['', '   ', 42 as unknown as string]) {
    const manager = new AgentSubscriptionManager(() => true);
    assert.throws(
      () => manager.registerPlan(planId, 'Plan', 10n, 'DAILY'),
      /planId must be a non-empty string/i
    );
  }
  for (const name of ['', '   ', null as unknown as string]) {
    const manager = new AgentSubscriptionManager(() => true);
    assert.throws(
      () => manager.registerPlan('plan', name, 10n, 'DAILY'),
      /plan name must be a non-empty string/i
    );
  }
});

test('subscribe rejects blank or non-string agents before verifying payment', () => {
  const cases: Array<[string, string]> = [
    ['', 'provider'],
    ['   ', 'provider'],
    [null as unknown as string, 'provider'],
    ['subscriber', ''],
    ['subscriber', 42 as unknown as string],
  ];
  for (const [subscriber, provider] of cases) {
    let verifications = 0;
    const manager = new AgentSubscriptionManager(() => {
      verifications++;
      return true;
    });
    manager.registerPlan('plan', 'Plan', 10n, 'DAILY');
    assert.throws(
      () => manager.subscribe(subscriber, provider, 'plan', 'tx-invalid'),
      /Subscriber and provider agents must be non-empty strings/,
      `${String(subscriber)} / ${String(provider)}`
    );
    assert.equal(verifications, 0);
  }
});

test('rejected subscribe attempts leave no pending verification state behind', () => {
  let verifications = 0;
  const manager = new AgentSubscriptionManager(() => {
    verifications++;
    return true;
  });
  manager.registerPlan('plan', 'Plan', 10n, 'DAILY');
  assert.throws(
    () => manager.subscribe('   ', 'provider', 'plan', 'tx-reusable'),
    /Subscriber and provider agents must be non-empty strings/
  );
  assert.equal(verifications, 0);
  const sub = manager.subscribe(' Subscriber ', ' Provider ', 'plan', 'tx-reusable');
  assert.equal(sub.subscriberAgent, 'subscriber');
  assert.equal(sub.providerAgent, 'provider');
  assert.equal(verifications, 1);
});
