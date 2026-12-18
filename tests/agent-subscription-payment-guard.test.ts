import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentSubscriptionManager } from '../src/lib/agent-subscription-manager.js';

function withClock(run: (setNow: (value: number) => void) => void): void {
  const saved = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try { run((value) => { now = value; }); } finally { Date.now = saved; }
}

test('reentrant subscription verification cannot reuse an in-flight payment hash', () => {
  withClock(() => {
    let nestedError: unknown;
    let verifications = 0;
    const manager = new AgentSubscriptionManager(() => {
      verifications++;
      if (verifications === 1) {
        try { manager.subscribe('Agent', 'Provider', 'p', 'tx-reentrant'); }
        catch (error) { nestedError = error; }
      }
      return true;
    });
    manager.registerPlan('p', 'Plan', 10n, 'DAILY', 2);
    const sub = manager.subscribe('Agent', 'Provider', 'p', 'tx-reentrant');
    assert.match((nestedError as Error).message, /already used/);
    assert.equal(verifications, 1);
    assert.equal(sub.totalSettledAmountAtomic, 10n);
    assert.throws(() => manager.subscribe('Agent', 'Provider', 'p', 'tx-reentrant'), /already used/);
  });
});

test('reentrant renewal cannot settle one period twice', () => {
  withClock((setNow) => {
    let nestedError: unknown;
    let manager!: AgentSubscriptionManager;
    let verifications = 0;
    manager = new AgentSubscriptionManager(() => {
      verifications++;
      if (verifications === 2) {
        try { manager.renew(sub.subscriptionId, 'tx-second'); }
        catch (error) { nestedError = error; }
      }
      return true;
    });
    manager.registerPlan('p', 'Plan', 10n, 'DAILY', 2);
    const sub = manager.subscribe('Agent', 'Provider', 'p', 'tx-first');
    setNow(sub.currentPeriodEnd + 1);
    const renewed = manager.renew(sub.subscriptionId, 'tx-renew');
    assert.match((nestedError as Error).message, /already in progress/);
    assert.equal(renewed.totalSettledAmountAtomic, 20n);
    assert.equal(renewed.currentPeriodEnd - renewed.currentPeriodStart, 86_400_000);
  });
});

test('payment verification must return literal true and releases its reservation on failure', () => {
  let result: unknown = Promise.resolve(true);
  const manager = new AgentSubscriptionManager((() => result) as () => boolean);
  manager.registerPlan('p', 'Plan', 10n, 'DAILY', 1);
  assert.throws(() => manager.subscribe('Agent', 'Provider', 'p', 'tx-retry'), /verification failed/);
  result = true;
  const sub = manager.subscribe('Agent', 'Provider', 'p', 'tx-retry');
  assert.equal(sub.status, 'ACTIVE');
});
