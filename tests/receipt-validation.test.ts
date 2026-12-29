import test from 'node:test';
import assert from 'node:assert/strict';
import { buildVerifiableReceipt, copyReceiptJson, downloadBatchReceiptsAsJson, parseAndValidateReceipt } from '../src/lib/receipt-exporter.js';
import { buildReceiptExportJson, serializeReceiptsCsv } from '../src/components/common/TxReceiptExportModal.js';
import { getStoredProofs, importProofs } from '../src/services/proof-logger.js';
import type { PaymentProofRecord } from '../src/types/proof.js';

const address = '0x' + '11'.repeat(20);
const txHash = '0x' + 'ab'.repeat(32);
const proof: PaymentProofRecord = {
  id: 'proof-1', timestamp: '2026-11-01T00:00:00Z', serviceName: 'weather', serviceDisplayName: 'Weather',
  endpointPath: '/', httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD', tokenAddress: address,
  amountFormatted: '1 pieUSD', amountRaw: '1000', payerAddress: address, payToAddress: address,
  status: 'simulated', responseStatus: 200,
};

test('both formats reject malformed fields instead of accepting truthy objects', () => {
  for (const bad of [null, [], { id: 'a', serviceName: 'b', network: 'unknown', payerAddress: {} },
    { ...proof, payerAddress: {} }, { ...proof, serviceDisplayName: undefined },
    { ...proof, network: 'unknown' }, { ...proof, amountRaw: '-1' },
    { ...proof, amountRaw: (2n ** 256n).toString() }, { ...proof, status: 'made-up' },
    { ...proof, status: 'settled' }, { ...proof, timestamp: 'not-a-date' }]) {
    assert.equal(parseAndValidateReceipt(bad).valid, false);
  }
  const canonical = buildVerifiableReceipt(proof);
  assert.equal(parseAndValidateReceipt({ ...canonical, protocol: { ...canonical.protocol, version: 99 } }).valid, false);
  assert.equal(parseAndValidateReceipt({ ...canonical, payment: { ...canonical.payment, payer: [] } }).valid, false);
});

test('valid export/import roundtrips remain structurally valid without claiming chain verification', () => {
  assert.equal(parseAndValidateReceipt(proof).valid, true);
  const exported = buildVerifiableReceipt(proof);
  assert.equal(exported.verification.clientVerified, false);
  const result = parseAndValidateReceipt(exported);
  assert.equal(result.valid, true, result.errors.join(', '));
  assert.equal(result.proofRecord?.payerAddress, proof.payerAddress);
  assert.equal(result.proofRecord?.amountRaw, proof.amountRaw);
});

test('receipt exports preserve simulation provenance and allow legacy reported settlements', () => {
  const simulatedAbort: PaymentProofRecord = {
    ...proof, source: 'simulation', status: 'aborted_502', responseStatus: 502,
  };
  const aborted = buildVerifiableReceipt(simulatedAbort);
  assert.equal(aborted.verification.source, 'simulation');
  assert.equal(aborted.service.responseStatus, 502);
  assert.equal(aborted.payment.settlement.settled, false);
  assert.equal(parseAndValidateReceipt(aborted).proofRecord?.source, 'simulation');
  assert.equal(parseAndValidateReceipt(aborted).proofRecord?.responseStatus, 502);

  const reported = buildVerifiableReceipt({...proof, status: 'settled', txHash});
  assert.equal(reported.verification.source, 'reported');
  assert.equal(reported.payment.settlement.txHash, txHash);
  assert.equal(reported.verification.clientVerified, false);
  assert.equal(reported.verification.securityAudit, undefined);
  assert.match(reported.verification.guaranteeNote, /verify the transaction/i);

  const legacy = structuredClone(reported) as unknown as {
    verification: {source?: string};
    service: {responseStatus?: number};
  };
  delete legacy.verification.source;
  delete legacy.service.responseStatus;
  assert.equal(parseAndValidateReceipt(legacy).valid, true);
  const {responseStatus: _responseStatus, ...legacyAbortService} = aborted.service;
  const legacyAbort = {...aborted, service: legacyAbortService, verification: undefined};
  assert.equal(parseAndValidateReceipt(legacyAbort).proofRecord?.responseStatus, 502);
  const previouslyImported = buildVerifiableReceipt({...proof, status: 'aborted_502', responseStatus: 400});
  assert.equal(previouslyImported.verification.source, 'reported');
  assert.equal(parseAndValidateReceipt(previouslyImported).valid, true);
});

test('receipt exports reject inconsistent sources, statuses, and transaction evidence', () => {
  const cases: Array<[PaymentProofRecord, RegExp]> = [
    [{...proof, source: 'simulation', status: 'settled', txHash}, /simulation/i],
    [{...proof, source: 'reported'}, /simulation/i],
    [{...proof, status: 'settled'}, /transaction hash/i],
    [{...proof, status: 'settled', txHash: '0x' + '00'.repeat(32)}, /transaction hash/i],
    [{...proof, status: 'settled', txHash, responseStatus: 502}, /HTTP/i],
    [{...proof, status: 'settled', txHash: '0x1234'}, /transaction hash/i],
    [{...proof, txHash}, /transaction hash/i],
    [{...proof, source: 'simulation', status: 'aborted_502', responseStatus: 400}, /HTTP/i],
    [{...proof, status: 'aborted_502', responseStatus: 200}, /HTTP/i],
  ];
  for (const [record, error] of cases) assert.throws(() => buildVerifiableReceipt(record), error);
  const unknownSource = {...proof, source: 'unknown'} as unknown as PaymentProofRecord;
  assert.throws(() => buildVerifiableReceipt(unknownSource), /source/i);

  const valid = buildVerifiableReceipt(proof);
  assert.equal(parseAndValidateReceipt({...valid, verification: {...valid.verification, source: 'reported'}}).valid, false);
});

test('CSV export neutralizes cells that begin with a tab or line break', () => {
  for (const prefix of ['\t', '\r', '\n']) {
    const csv = serializeReceiptsCsv([{ ...proof, serviceName: `${prefix}plain` }]);
    const dataLine = csv.split('\r\n')[1];
    assert.ok(dataLine.startsWith(`"\'${prefix}plain"`), JSON.stringify(dataLine));
  }
  const escaped = serializeReceiptsCsv([{ ...proof, serviceName: '\t"quoted"' }]);
  assert.match(escaped, /"'\t""quoted"""/);
});

test('invalid records stop batch downloads, clipboard output, and CSV exports', async (t) => {
  const invalid = {...proof, txHash};
  const createUrl = t.mock.method(URL, 'createObjectURL');
  assert.throws(() => downloadBatchReceiptsAsJson([proof, invalid]), /transaction hash/i);
  assert.equal(createUrl.mock.callCount(), 0);
  await assert.rejects(copyReceiptJson(invalid), /transaction hash/i);
  assert.throws(() => buildReceiptExportJson([proof, invalid]), /transaction hash/i);
  assert.throws(() => serializeReceiptsCsv([proof, invalid]), /transaction hash/i);
});

test('storage recovers from wrong shapes and excludes invalid imported records', () => {
  let raw = '{}';
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: () => raw, setItem: (_key: string, value: string) => { raw = value; },
  } });
  assert.deepEqual(getStoredProofs(), []);
  raw = JSON.stringify([proof, { id: 'bad' }]);
  assert.deepEqual(getStoredProofs(), [proof]);
  assert.deepEqual(importProofs([{ ...proof, id: 'new' }, { id: 'bad' } as PaymentProofRecord]), { added: 1, skipped: 0, total: 2 });
});

test('a no-authorization placeholder cannot silently discard authorization evidence', () => {
  const receipt = buildVerifiableReceipt(proof);
  const placeholder = receipt.payment.authorization;
  assert.equal(placeholder.nonce, '0x0');
  assert.equal(parseAndValidateReceipt(JSON.parse(JSON.stringify(receipt))).valid, true);

  const legacy = {...receipt.payment, authorization: {nonce: '0x0'}};
  assert.equal(parseAndValidateReceipt({...receipt, payment: legacy}).valid, true);

  for (const fields of [{validAfter: 1}, {validBefore: 60}, {v: 0},
    {r: '0x' + '11'.repeat(32)}, {s: '0x' + '22'.repeat(32)}]) {
    const authorization = {...placeholder, ...fields};
    const result = parseAndValidateReceipt({...receipt, payment: {...receipt.payment, authorization}});
    assert.equal(result.valid, false, JSON.stringify(fields));
    assert.match(result.errors.join(' '), /authorization/i);
  }
  const nonce = '0x' + '00'.repeat(32);
  const authorization = {...placeholder, nonce, validBefore: 60, v: 0};
  const imported = parseAndValidateReceipt({...receipt, payment: {...receipt.payment, authorization}});
  assert.equal(imported.proofRecord?.eip3009Details?.nonce, nonce);
});
