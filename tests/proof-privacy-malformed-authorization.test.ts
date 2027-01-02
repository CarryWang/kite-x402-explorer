import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { hasPrivateFields, redactProof } from '../src/lib/proof-privacy.js';
import { getStoredProofs } from '../src/services/proof-logger.js';
import type { PaymentProofRecord } from '../src/types/proof.js';

const key = 'kite_x402_proof_records_v1';
const address = '0x' + '11'.repeat(20);
const clean: PaymentProofRecord = {
  id: 'clean', timestamp: '2026-12-22T01:00:00Z', serviceName: 'weather', serviceDisplayName: 'Weather',
  endpointPath: '/v1/weather', httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD',
  tokenAddress: address, amountFormatted: '1 pieUSD', amountRaw: '1000',
  payerAddress: address, payToAddress: address, source: 'simulation', status: 'simulated',
  responseStatus: 200,
  eip3009Details: {
    from: address, to: address, value: '1000', nonce: '0x' + '22'.repeat(32),
    validAfter: 0, validBefore: 60,
  },
};
const secret = 'signed-authorization-payload';

function storage(t: TestContext, initial: unknown[]) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const state = { raw: JSON.stringify(initial), writes: 0 };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (name: string) => name === key ? state.raw : null,
    setItem: (name: string, raw: string) => {
      assert.equal(name, key);
      state.raw = raw;
      state.writes++;
    },
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  return state;
}

test('malformed authorization values are treated as private and dropped instead of projected', () => {
  for (const eip3009Details of [secret, null, ['unsigned-looking-data']]) {
    const candidate = { ...clean, eip3009Details } as unknown as PaymentProofRecord;
    assert.equal(hasPrivateFields(candidate), true, JSON.stringify(eip3009Details));
    assert.equal('eip3009Details' in redactProof(candidate), false, JSON.stringify(eip3009Details));
  }
  assert.equal(hasPrivateFields(clean), false);
  assert.deepEqual(redactProof(clean), clean);
});

test('storage reads rewrite records whose only private payload hides in a malformed authorization', (t) => {
  const state = storage(t, [{ ...clean, id: 'malformed', eip3009Details: secret }]);
  assert.deepEqual(getStoredProofs(), []);
  assert.equal(state.writes, 1);
  assert.equal(state.raw.includes(secret), false);
  assert.deepEqual(JSON.parse(state.raw), []);
});

test('clean unsigned authorization records do not trigger a storage rewrite', (t) => {
  const state = storage(t, [clean]);
  assert.deepEqual(getStoredProofs(), [clean]);
  assert.equal(state.writes, 0);
});
