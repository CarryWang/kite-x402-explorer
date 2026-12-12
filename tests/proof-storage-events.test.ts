import test from 'node:test';
import assert from 'node:assert/strict';
import { subscribeToProofs, saveProof } from '../src/services/proof-logger.js';
import type { PaymentProofRecord } from '../src/types/proof.js';

const proofStoreName = 'kite_x402_proof_records_v1';
const fixture: PaymentProofRecord = {
  id: 'storage-alpha', timestamp: '2026-11-01T00:00:00Z',
  serviceName: 'alpha', serviceDisplayName: 'Alpha Fixture', endpointPath: '/v1/alpha',
  httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD',
  tokenAddress: '0x' + '4'.repeat(40), amountFormatted: '0.001 pieUSD', amountRaw: '1000000000000000',
  payerAddress: '0x' + '1'.repeat(40), payToAddress: '0x' + '5'.repeat(40),
  status: 'simulated', responseStatus: 200,
};

function createStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear() { values.clear(); },
    getItem(name) { return values.get(name) ?? null; },
    setItem(name, value) { values.set(name, value); },
    removeItem(name) { values.delete(name); },
    key(index) { return [...values.keys()][index] ?? null; },
  };
}

class StorageWindow extends EventTarget {
  readonly activeStorageHandlers = new Set<EventListenerOrEventListenerObject>();
  constructor(readonly localStorage: Storage) { super(); }
  override addEventListener(name: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions) {
    if (name === 'storage' && listener) this.activeStorageHandlers.add(listener);
    super.addEventListener(name, listener, options);
  }
  override removeEventListener(name: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | EventListenerOptions) {
    if (name === 'storage' && listener) this.activeStorageHandlers.delete(listener);
    super.removeEventListener(name, listener, options);
  }
}

function environment(run: (context: {
  storage: Storage; target: StorageWindow;
  subscribe: typeof subscribeToProofs;
  emit: (name: string | null, area?: Storage, oldPayload?: string | null) => void;
}) => void) {
  const savedWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const savedStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = createStorage(), target = new StorageWindow(storage);
  const cleanups: (() => void)[] = [];
  Object.defineProperty(globalThis, 'window', { configurable: true, value: target });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  try {
    run({ storage, target, subscribe(listener) {
      const unsubscribe = subscribeToProofs(listener); cleanups.push(unsubscribe); return unsubscribe;
    }, emit(name, area = storage, oldPayload = null) {
      const event = new Event('storage');
      Object.defineProperties(event, { key: { value: name }, storageArea: { value: area }, newValue: { value: oldPayload } });
      target.dispatchEvent(event);
    } });
  } finally {
    // 即使断言失败也先卸载本轮订阅，再恢复全局；不污染同文件的后续案例。
    cleanups.reverse().forEach((unsubscribe) => unsubscribe());
    if (savedWindow) Object.defineProperty(globalThis, 'window', savedWindow); else Reflect.deleteProperty(globalThis, 'window');
    if (savedStorage) Object.defineProperty(globalThis, 'localStorage', savedStorage); else Reflect.deleteProperty(globalThis, 'localStorage');
  }
}

test('same-tab save still notifies its subscriber once', () => environment(({ subscribe, storage }) => {
  const observed: PaymentProofRecord[][] = [];
  subscribe((proofs) => observed.push(proofs));
  const saved = saveProof(fixture);
  assert.deepEqual(observed, [[saved]]);
  assert.deepEqual(JSON.parse(storage.getItem(proofStoreName)!), [saved]);
}));

test('one storage event reads the current snapshot once for each active subscriber', () => environment(({ subscribe, storage, emit }) => {
  const first: PaymentProofRecord[][] = [], second: PaymentProofRecord[][] = [];
  subscribe((proofs) => first.push(proofs)); subscribe((proofs) => second.push(proofs));
  const current = { ...fixture, id: 'storage-beta', serviceName: 'beta' };
  const raw = JSON.stringify([current]); storage.setItem(proofStoreName, raw);
  // 队列中旧事件的newValue不能覆盖当前存储；通知只重新读取，不回写。
  emit(proofStoreName, storage, JSON.stringify([fixture]));
  assert.deepEqual(first, [[current]]); assert.deepEqual(second, [[current]]);
  assert.equal(storage.getItem(proofStoreName), raw);
}));

test('removeItem and clear events notify empty current snapshots', () => environment(({ subscribe, storage, emit }) => {
  const observed: PaymentProofRecord[][] = [];
  subscribe((proofs) => observed.push(proofs));
  storage.setItem(proofStoreName, JSON.stringify([fixture])); storage.removeItem(proofStoreName); emit(proofStoreName);
  storage.setItem(proofStoreName, JSON.stringify([fixture])); storage.clear(); emit(null);
  assert.deepEqual(observed, [[], []]); assert.equal(storage.getItem(proofStoreName), null);
}));

test('unrelated keys and another storage area do not notify', () => environment(({ subscribe, emit, storage }) => {
  let calls = 0; subscribe(() => calls++);
  storage.setItem(proofStoreName, JSON.stringify([fixture]));
  emit('appearancePreference'); emit(proofStoreName, createStorage()); emit(null, createStorage());
  assert.equal(calls, 0);
}));

test('window listener is shared until the final unsubscribe and supports resubscription', () => environment(({ subscribe, target, emit }) => {
  let first = 0, second = 0;
  const offFirst = subscribe(() => first++), offSecond = subscribe(() => second++);
  assert.equal(target.activeStorageHandlers.size, 1);
  offFirst(); assert.equal(target.activeStorageHandlers.size, 1); emit(proofStoreName);
  assert.equal(first, 0); assert.equal(second, 1);
  offSecond(); offSecond(); assert.equal(target.activeStorageHandlers.size, 0); emit(proofStoreName);
  assert.equal(second, 1);
  const offAgain = subscribe(() => first++); assert.equal(target.activeStorageHandlers.size, 1); emit(proofStoreName);
  assert.equal(first, 1); offAgain(); assert.equal(target.activeStorageHandlers.size, 0);
}));

test('external storage reuses record validation and malformed-JSON recovery without rewriting', () => environment(({ subscribe, storage, emit }) => {
  const observed: PaymentProofRecord[][] = [];
  subscribe((proofs) => observed.push(proofs));
  const raw = JSON.stringify([fixture, { id: 'not-a-proof' }]); storage.setItem(proofStoreName, raw); emit(proofStoreName);
  assert.deepEqual(observed, [[fixture]]); assert.equal(storage.getItem(proofStoreName), raw);
  const warn = console.warn; console.warn = () => {};
  try { storage.setItem(proofStoreName, '{'); emit(proofStoreName); } finally { console.warn = warn; }
  assert.deepEqual(observed, [[fixture], []]); assert.equal(storage.getItem(proofStoreName), '{');
}));
