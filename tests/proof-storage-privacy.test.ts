import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { getStoredProofs, importProofs, saveProof, subscribeToProofs } from '../src/services/proof-logger.js';
import { buildVerifiableReceipt, copyReceiptJson, parseAndValidateReceipt } from '../src/lib/receipt-exporter.js';
import { buildReceiptExportJson, serializeReceiptsCsv } from '../src/components/common/TxReceiptExportModal.js';
import type { PaymentProofRecord } from '../src/types/proof.js';

const key = 'kite_x402_proof_records_v1';
const payer = '0x' + '11'.repeat(20);
const recipient = '0x' + '22'.repeat(20);
const metadata = {
  from: payer, to: recipient, value: '1000', nonce: '0x' + '33'.repeat(32), validAfter: 0, validBefore: 60,
};
const unsigned: PaymentProofRecord = {
  id: 'offline', timestamp: '2026-12-22T01:00:00Z', serviceName: 'weather', serviceDisplayName: 'Weather',
  endpointPath: '/v1/weather', httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD',
  tokenAddress: '0x' + '44'.repeat(20), amountFormatted: '1 pieUSD', amountRaw: '1000',
  payerAddress: payer, payToAddress: recipient, source: 'simulation', status: 'simulated',
  responseStatus: 200, eip3009Details: metadata,
};
const marker = 'offline-signature-fixture';
const signed = {
  ...unsigned, signedAuthorizationPayload: marker, rawChallengeHeader: marker,
  responseBodySnippet: JSON.stringify({ echo: marker }), extra: { signature: marker },
  eip3009Details: { ...metadata, v: 27, r: '0x' + 'aa'.repeat(32), s: '0x' + 'bb'.repeat(32), signature: marker },
};

function storage(t: TestContext, initial: unknown[] = []) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const state = { raw: JSON.stringify(initial), denied: false, writes: 0, updates: [] as PaymentProofRecord[][] };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (name: string) => name === key ? state.raw : null,
    setItem(name: string, raw: string) {
      assert.equal(name, key);
      if (state.denied) throw new Error(marker);
      state.raw = raw;
      state.writes++;
    },
  } });
  const off = subscribeToProofs(records => state.updates.push(records));
  t.after(() => {
    off();
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  });
  return state;
}

test('save retains audit metadata only, including the return value and listener snapshot', t => {
  const state = storage(t);
  const input = structuredClone(signed);
  assert.deepEqual(saveProof(input), unsigned);
  assert.deepEqual(input, signed);
  assert.deepEqual(JSON.parse(state.raw), [unsigned]);
  assert.deepEqual(state.updates, [[unsigned]]);
  assert.deepEqual(getStoredProofs(), [unsigned]);
  assert.equal(state.writes, 1);
});

test('raw and receipt imports validate before discarding signatures and deduplicating', t => {
  const state = storage(t);
  const parsed = parseAndValidateReceipt(buildVerifiableReceipt({ ...signed, id: 'receipt' }));
  assert.ok(parsed.valid && parsed.proofRecord);
  const bad = { ...signed, eip3009Details: { ...signed.eip3009Details, r: 'bad' } };
  const result = importProofs([bad, signed, signed, parsed.proofRecord]);
  assert.deepEqual(result, { added: 2, skipped: 0, total: 2 });
  const expected = [unsigned, { ...unsigned, id: 'receipt' }];
  assert.deepEqual(JSON.parse(state.raw), expected);
  assert.deepEqual(state.updates, [expected]);
  assert.equal(signed.signedAuthorizationPayload, marker);
});

test('legacy reads migrate once and preserve adjacent unsigned and reported metadata', t => {
  const reported = { ...unsigned, id: 'reported', status: 'failed', source: 'reported', txHash: '0x' + '77'.repeat(32) };
  const state = storage(t, [signed, reported]);
  assert.deepEqual(getStoredProofs(), [unsigned, reported]);
  assert.deepEqual(JSON.parse(state.raw), [unsigned, reported]);
  assert.deepEqual(getStoredProofs(), [unsigned, reported]);
  assert.equal(state.writes, 1);
  assert.deepEqual(state.updates, []);
});

test('a blocked migration still returns safe data and retries without logging the raw error', t => {
  const state = storage(t, [signed]);
  const warn = t.mock.method(console, 'warn', () => {});
  state.denied = true;
  assert.deepEqual(getStoredProofs(), [unsigned]);
  assert.equal(warn.mock.callCount(), 1);
  assert.ok(!warn.mock.calls[0].arguments.map(String).join(' ').includes(marker));
  state.denied = false;
  assert.deepEqual(getStoredProofs(), [unsigned]);
  assert.deepEqual(JSON.parse(state.raw), [unsigned]);
});

test('malformed authorization or source cannot hide a readable neighbor or carry nested payloads', t => {
  const malformed = [
    { ...signed, id: 'array', eip3009Details: { ...metadata, from: [payer] } },
    { ...signed, id: 'object', source: { signature: marker } },
  ];
  const state = storage(t, [...malformed, signed]);
  assert.deepEqual(getStoredProofs(), [unsigned]);
  assert.deepEqual(importProofs(malformed as unknown as PaymentProofRecord[]), { added: 0, skipped: 0, total: 1 });
  assert.deepEqual(JSON.parse(state.raw), [unsigned]);
});

test('a partial signature alone triggers migration even when the top-level fields are clean', t => {
  const state = storage(t, [{ ...unsigned, eip3009Details: { ...metadata, s: signed.eip3009Details.s } }]);
  assert.deepEqual(getStoredProofs(), [unsigned]);
  assert.deepEqual(JSON.parse(state.raw), [unsigned]);
  assert.equal(state.writes, 1);
});

test('migration leaves a newer snapshot written by another tab untouched', t => {
  const state = storage(t, [signed]);
  const newer = { ...unsigned, id: 'peer' };
  const read = t.mock.method(localStorage, 'getItem', () => state.raw);
  read.mock.mockImplementationOnce(() => {
    const initial = state.raw;
    state.raw = JSON.stringify([newer]);
    return initial;
  });
  assert.deepEqual(getStoredProofs(), [unsigned]);
  assert.deepEqual(getStoredProofs(), [newer]);
  assert.equal(state.writes, 0);
});

test('live signed records expose only unsigned authorization metadata in every receipt output', async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  let copied = '';
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {
    clipboard: { writeText: async (text: string) => { copied = text; } },
  } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'navigator', previous);
    else Reflect.deleteProperty(globalThis, 'navigator');
  });

  const single = buildVerifiableReceipt(signed);
  const batch = buildReceiptExportJson([signed]);
  const csv = serializeReceiptsCsv([signed]);
  assert.equal(await copyReceiptJson(signed), true);
  for (const output of [JSON.stringify(single), batch, csv, copied]) {
    for (const secret of [marker, signed.eip3009Details.r, signed.eip3009Details.s]) {
      assert.equal(output.includes(secret), false);
    }
    assert.match(output, /weather/);
  }
  const { nonce, validAfter, validBefore } = metadata;
  assert.deepEqual(single.payment.authorization, { nonce, validAfter, validBefore });
  const serialized = JSON.parse(JSON.stringify(single));
  assert.deepEqual(JSON.parse(batch).receipts, [serialized]);
  assert.deepEqual(JSON.parse(copied), serialized);
  assert.equal(signed.eip3009Details.v, 27);
});

test('legacy receipt signatures are checked before redaction', () => {
  const receipt = buildVerifiableReceipt(unsigned);
  const authorization = { ...receipt.payment.authorization, v: 27, r: signed.eip3009Details.r, s: signed.eip3009Details.s };
  const legacy = { ...receipt, payment: { ...receipt.payment, authorization } };
  assert.deepEqual(parseAndValidateReceipt(legacy).proofRecord?.eip3009Details, metadata);
  authorization.r = 'malformed';
  assert.equal(parseAndValidateReceipt(legacy).valid, false);
});
