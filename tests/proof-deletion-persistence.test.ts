import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { clearAllProofs, deleteProof, getStoredProofs, subscribeToProofs } from '../src/services/proof-logger.js';
import type { PaymentProofRecord } from '../src/types/proof.js';

const historySlot = 'kite_x402_proof_records_v1';
const address = '0x' + '11'.repeat(20);
const first: PaymentProofRecord = {
  id: 'delete-first', timestamp: '2026-12-01T00:00:00Z', serviceName: 'weather',
  serviceDisplayName: 'Weather', endpointPath: '/v1/weather', httpMethod: 'GET',
  network: 'eip155:2368', tokenSymbol: 'pieUSD', tokenAddress: address,
  amountFormatted: '1 pieUSD', amountRaw: '1000', payerAddress: address,
  payToAddress: address, status: 'simulated', responseStatus: 200,
};
const second: PaymentProofRecord = { ...first, id: 'delete-second' };

function storageFixture(t: TestContext) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>([
    [historySlot, JSON.stringify([first, second])], ['unrelated-setting', 'keep'],
  ]);
  const events: PaymentProofRecord[][] = [];
  const storedAtNotification: PaymentProofRecord[][] = [];
  const errors: unknown[][] = [];
  const failures = { write: false, remove: false };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (failures.write) throw new DOMException('Test storage write denied', 'QuotaExceededError');
      values.set(key, value);
    },
    removeItem: (key: string) => {
      if (failures.remove) throw new DOMException('Test storage removal denied', 'SecurityError');
      values.delete(key);
    },
  } });
  t.mock.method(console, 'error', (...args: unknown[]) => { errors.push(args); });
  const unsubscribe = subscribeToProofs((proofs) => {
    // 通知必须对应已提交的存储状态；组件正是用此快照更新抽屉。
    events.push(proofs);
    storedAtNotification.push(getStoredProofs());
  });
  t.after(() => {
    unsubscribe();
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  return { values, events, storedAtNotification, errors, failures, unsubscribe };
}

test('failed single deletion does not publish a record list that was not persisted', (t) => {
  const f = storageFixture(t);
  f.failures.write = true;
  assert.equal(deleteProof(first.id), undefined);
  assert.deepEqual(getStoredProofs(), [first, second]);
  assert.deepEqual(f.events, []);
  assert.equal(f.errors.length, 1);
});

test('failed clear does not announce that persisted receipts have disappeared', (t) => {
  const f = storageFixture(t);
  f.failures.remove = true;
  assert.equal(clearAllProofs(), undefined);
  assert.deepEqual(getStoredProofs(), [first, second]);
  assert.deepEqual(f.events, []);
  assert.equal(f.errors.length, 1);
});

test('successful single deletion publishes only the committed remaining records', (t) => {
  const f = storageFixture(t);
  assert.equal(deleteProof(first.id), undefined);
  assert.deepEqual(getStoredProofs(), [second]);
  assert.deepEqual(f.events, [[second]]);
  assert.deepEqual(f.storedAtNotification, f.events);
  assert.equal(f.values.get('unrelated-setting'), 'keep');
  assert.equal(f.errors.length, 0);
});

test('successful clear removes only receipt storage before notifying subscribers', (t) => {
  const f = storageFixture(t);
  assert.equal(clearAllProofs(), undefined);
  assert.equal(f.values.has(historySlot), false);
  assert.deepEqual(f.events, [[]]);
  assert.deepEqual(f.storedAtNotification, f.events);
  assert.equal(f.values.get('unrelated-setting'), 'keep');
  assert.equal(f.errors.length, 0);
});

test('a denied single deletion can be retried with the original record identity', (t) => {
  const f = storageFixture(t);
  const failed = t.mock.fn();
  f.failures.write = true;
  deleteProof(first.id, failed);
  assert.equal(failed.mock.callCount(), 1);
  f.failures.write = false;
  deleteProof(first.id, failed);
  assert.equal(failed.mock.callCount(), 1);
  assert.deepEqual(getStoredProofs(), [second]);
  assert.deepEqual(f.events, [[second]]);
});

test('a denied clear can be retried and still respects unsubscribe', (t) => {
  const f = storageFixture(t);
  const failed = t.mock.fn();
  f.failures.remove = true;
  clearAllProofs(failed);
  assert.equal(failed.mock.callCount(), 1);
  f.failures.remove = false;
  f.unsubscribe();
  clearAllProofs(failed);
  assert.equal(failed.mock.callCount(), 1);
  assert.deepEqual(getStoredProofs(), []);
  assert.deepEqual(f.events, []);
});
