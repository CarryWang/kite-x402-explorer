import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentSubscriptionManager, type SubscriptionInterval } from '../src/lib/agent-subscription-manager.js';

function withClock(run: (setNow: (value: number) => void) => void): void {
  const saved = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try { run((value) => { now = value; }); } finally { Date.now = saved; }
}

test('JSON strings naming inherited properties cannot create subscription plans', () => {
  // JSON 字符串不应因命中 Object 原型而被当作周期，逐项观察后统一断言。
  const inputs: unknown[] = JSON.parse('["constructor","toString","__proto__","valueOf","hasOwnProperty","isPrototypeOf"]');
  const observed = inputs.map((input) => {
    const manager = new AgentSubscriptionManager(() => true);
    try { manager.registerPlan('p', 'Plan', 10n, input as SubscriptionInterval); return 'accepted'; }
    catch (error) { return (error as Error).message; }
  });
  assert.deepEqual(observed, inputs.map(() => 'Invalid subscription plan'));
});

test('an invalid replacement leaves the existing period and allowance usable', () => {
  withClock((setNow) => {
    const manager = new AgentSubscriptionManager(() => true);
    manager.registerPlan('p', 'Daily', 10n, 'DAILY', 2);
    let rejected = false;
    try { manager.registerPlan('p', 'Invalid', 99n, JSON.parse('"constructor"'), 999); }
    catch (error) { assert.equal((error as Error).message, 'Invalid subscription plan'); rejected = true; }
    const sub = manager.subscribe('Agent', 'Provider', 'p', 'fixture-first');
    assert.equal(rejected, true);
    assert.equal(sub.priceAtomic, 10n);
    assert.equal(sub.currentPeriodEnd - sub.currentPeriodStart, 86_400_000);
    assert.equal(manager.recordCall(sub.subscriptionId).remainingCalls, 1);
    setNow(sub.currentPeriodEnd + 1);
    assert.equal(manager.recordCall(sub.subscriptionId).allowed, false);
  });
});

test('non-string interval values are rejected without coercing caller objects', () => {
  let coercions = 0;
  const inputs: unknown[] = [new String('DAILY'), { [Symbol.toPrimitive]() { coercions++; return 'DAILY'; } }, null, undefined, 1];
  const observed = inputs.map((input) => {
    const manager = new AgentSubscriptionManager(() => true);
    try { manager.registerPlan('p', 'Plan', 10n, input as SubscriptionInterval); return 'accepted'; }
    catch (error) { return (error as Error).message; }
  });
  assert.deepEqual(observed, inputs.map(() => 'Invalid subscription plan'));
  assert.equal(coercions, 0);
});

test('ordinary unsupported strings retain the existing fixed validation error', () => {
  for (const interval of ['HOURLY', 'daily', '', 'DAILY ']) {
    const manager = new AgentSubscriptionManager(() => true);
    assert.throws(() => manager.registerPlan('p', 'Plan', 10n, interval as SubscriptionInterval), { message: 'Invalid subscription plan' });
  }
});

test('all supported intervals retain their duration, default quota and snapshot behavior', () => {
  withClock((setNow) => {
    for (const [interval, duration] of [['DAILY', 86_400_000], ['WEEKLY', 604_800_000], ['MONTHLY', 2_592_000_000]] as const) {
      setNow(1_000_000);
      const manager = new AgentSubscriptionManager(() => true);
      const plan = manager.registerPlan('p', 'Plan', 10n, interval);
      assert.equal(plan.interval, interval);
      assert.equal(plan.intervalMs, duration);
      assert.equal(plan.maxCallsPerInterval, 1000);
      plan.intervalMs = 1;
      const sub = manager.subscribe('AGENT', 'PROVIDER', 'p', 'fixture-first');
      assert.equal(sub.currentPeriodEnd - sub.currentPeriodStart, duration);
      assert.equal(sub.subscriberAgent, 'agent');
      setNow(sub.currentPeriodEnd - 1);
      assert.deepEqual(manager.recordCall(sub.subscriptionId), { allowed: true, remainingCalls: 999 });
      setNow(sub.currentPeriodEnd + 1);
      assert.equal(manager.recordCall(sub.subscriptionId).allowed, false);
    }
  });
});

test('price, allowance, payment verification and renewal policies remain unchanged', () => {
  withClock((setNow) => {
    // 只观察可信验证回调的模型行为，不把返回 true 当成真实支付凭据。
    const verified: bigint[] = [];
    const manager = new AgentSubscriptionManager((_tx, payment) => { verified.push(payment.amountAtomic); return true; });
    for (const [price, quota] of [[0n, 1], [10n, 0], [10n, 1.5]] as const) {
      assert.throws(() => manager.registerPlan('bad', 'Bad', price, 'DAILY', quota), { message: 'Invalid subscription plan' });
    }
    manager.registerPlan('p', 'Plan', 10n, 'DAILY', 2);
    const sub = manager.subscribe('Agent', 'Provider', 'p', 'fixture-first');
    assert.throws(() => manager.subscribe('Agent', 'Provider', 'p', 'fixture-first'), /Payment transaction already used/);
    assert.throws(() => manager.renew(sub.subscriptionId, 'fixture-renew'), /Current subscription period has not ended/);
    setNow(sub.currentPeriodEnd + 1);
    const renewed = manager.renew(sub.subscriptionId, 'fixture-renew');
    assert.equal(renewed.totalSettledAmountAtomic, 20n);
    assert.equal(renewed.currentPeriodEnd - renewed.currentPeriodStart, 86_400_000);
    assert.deepEqual(verified, [10n, 10n]);
    assert.equal(manager.recordCall(sub.subscriptionId).remainingCalls, 1);
    const unverified = new AgentSubscriptionManager();
    unverified.registerPlan('p', 'Plan', 10n, 'DAILY');
    assert.throws(() => unverified.subscribe('A', 'B', 'p', 'fixture-no-verifier'), /Subscription payment verification failed/);
  });
});
