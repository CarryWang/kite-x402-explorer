import assert from 'node:assert/strict';
import test from 'node:test';
import { isProofRecord, isProofTimestamp, proofRecordErrors } from '../src/lib/proof-schema.js';
import { validateReceiptEvidence } from '../src/lib/receipt-exporter.js';
import { ReceiptAnomalyAuditor } from '../src/lib/receipt-auditor.js';
import type { PaymentProofRecord } from '../src/types/proof.js';

const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
const C = `0x${'33'.repeat(20)}` as const;

const proof = (timestamp: string): PaymentProofRecord => ({
  id: 'proof',
  timestamp,
  serviceName: 'service',
  serviceDisplayName: 'Service',
  endpointPath: '/tool',
  httpMethod: 'GET',
  network: 'eip155:2368',
  tokenSymbol: 'pieUSD',
  tokenAddress: C,
  amountFormatted: '0.1',
  amountRaw: '100000',
  payerAddress: A,
  payToAddress: B,
  status: 'simulated',
  responseStatus: 200,
});

test('proof records reject impossible calendar timestamps and non-ISO dates', () => {
  for (const timestamp of [
    '2026-02-30T00:00:00Z',
    '2026-13-01T00:00:00Z',
    '2026-11-01',
    'Nov 1, 2026',
    'not-a-date',
  ]) {
    assert.equal(isProofTimestamp(timestamp), false, timestamp);
    assert.equal(isProofRecord(proof(timestamp)), false, timestamp);
    assert.ok(proofRecordErrors(proof(timestamp)).includes('Invalid timestamp'), timestamp);
    assert.throws(() => validateReceiptEvidence(proof(timestamp)), /Invalid timestamp/, timestamp);
  }
});

test('canonical UTC proof timestamps remain valid', () => {
  for (const timestamp of ['2026-11-01T00:00:00Z', '2026-11-01T00:00:00.000Z']) {
    assert.equal(isProofTimestamp(timestamp), true, timestamp);
    assert.equal(isProofRecord(proof(timestamp)), true, timestamp);
    assert.equal(validateReceiptEvidence(proof(timestamp)), 'simulation', timestamp);
  }
});

test('receipt auditing flags impossible calendar dates instead of normalizing them', () => {
  const auditor = new ReceiptAnomalyAuditor();
  const result = auditor.auditSingle(proof('2026-02-30T00:00:00Z'));
  assert.equal(result.hasAnomaly, true);
  assert.equal(result.code, 'TIMESTAMP_OUT_OF_BOUNDS');
});

test('legacy receipts with UTC offsets keep their original local calendar day', () => {
  for (const value of ['2024-02-29T00:00:00+08:00', '2026-12-31T23:59:59.1-05:00']) {
    assert.equal(isProofRecord(proof(value)), true);
    assert.equal(validateReceiptEvidence(proof(value)), 'simulation');
  }
  assert.equal(isProofRecord(proof('2026-02-29T00:00:00+08:00')), false);
});
