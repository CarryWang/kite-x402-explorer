import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { deleteProof, getStoredProofs, importProofs, saveProof, subscribeToProofs } from '../src/services/proof-logger.js';
import type { PaymentProofRecord } from '../src/types/proof.js';

const proofStoreName = 'kite_x402_proof_records_v1';
const address = '0x' + '11'.repeat(20);
const existing: PaymentProofRecord = {
  id: 'existing-proof', timestamp: '2026-12-01T00:00:00Z', serviceName: 'weather',
  serviceDisplayName: 'Weather', endpointPath: '/v1/weather', httpMethod: 'GET',
  network: 'eip155:2368', tokenSymbol: 'pieUSD', tokenAddress: address,
  amountFormatted: '1 pieUSD', amountRaw: '1000', payerAddress: address,
  payToAddress: address, status: 'simulated', responseStatus: 200,
};
const incoming: PaymentProofRecord = { ...existing, id: 'incoming-proof' };

function storageFixture(t: TestContext) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>([[proofStoreName, JSON.stringify([existing])]]);
  const events: PaymentProofRecord[][] = [];
  const errors: unknown[][] = [];
  const failures = { read: false, write: true };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => {
      if (failures.read) throw new DOMException('Test storage read denied', 'SecurityError');
      return values.get(key) ?? null;
    },
    setItem: (key: string, value: string) => {
      if (failures.write) throw new DOMException('Test storage write denied', 'QuotaExceededError');
      values.set(key, value);
    },
    removeItem: (key: string) => values.delete(key),
  } });
  t.mock.method(console, 'error', (...args: unknown[]) => { errors.push(args); });
  const unsubscribe = subscribeToProofs((proofs) => events.push(proofs));
  t.after(() => {
    unsubscribe();
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  return { values, events, errors, failures };
}

test('failed proof save returns null and does not publish an unsaved record', (t) => {
  const f = storageFixture(t);
  assert.equal(saveProof({ ...existing, id: 'unsaved-proof' }), null);
  assert.deepEqual(f.events, []);
  assert.deepEqual(getStoredProofs(), [existing]);
  assert.equal(f.errors.length, 1);
});

test('failed proof save can be retried once storage accepts writes', (t) => {
  const f = storageFixture(t);
  assert.equal(saveProof({ ...existing, id: 'retry-proof' }), null);
  f.failures.write = false;
  const saved = saveProof({ ...existing, id: 'retry-proof' });
  assert.equal(saved?.id, 'retry-proof');
  assert.deepEqual(f.events, [[saved, existing]]);
  assert.deepEqual(getStoredProofs(), [saved, existing]);
});

test('failed proof import reports nothing added and leaves stored records untouched', (t) => {
  const f = storageFixture(t);
  const result = importProofs([incoming]);
  assert.equal(result.added, 0);
  assert.equal(result.skipped, 0);
  assert.equal(result.total, 1);
  assert.match(result.error ?? '', /persist/i);
  assert.deepEqual(f.events, []);
  assert.deepEqual(getStoredProofs(), [existing]);
  assert.equal(f.errors.length, 1);
});

test('retried proof import commits and notifies only after storage succeeds', (t) => {
  const f = storageFixture(t);
  importProofs([incoming]);
  f.failures.write = false;
  assert.deepEqual(importProofs([incoming]), { added: 1, skipped: 0, total: 2 });
  assert.deepEqual(f.events, [[existing, incoming]]);
  assert.deepEqual(getStoredProofs(), [existing, incoming]);
});

for (const operation of ['save', 'import', 'delete'] as const) {
  test(`a failed read cannot turn a proof ${operation} into a replacement of the log`, t => {
    const f = storageFixture(t);
    f.failures.write = false;
    f.failures.read = true;
    t.mock.method(console, 'warn', () => {});
    if (operation === 'save') assert.equal(saveProof(incoming), null);
    if (operation === 'import') {
      const result = importProofs([incoming]);
      assert.equal(result.added, 0);
      assert.match(result.error ?? '', /read/i);
    }
    if (operation === 'delete') {
      const failed = t.mock.fn();
      deleteProof(incoming.id, failed);
      assert.equal(failed.mock.callCount(), 1);
    }
    assert.deepEqual(f.events, []);
    f.failures.read = false;
    assert.deepEqual(getStoredProofs(), [existing]);
    assert.equal(saveProof(incoming)?.id, incoming.id);
    assert.deepEqual(f.events, [[incoming, existing]]);
  });
}
