import assert from 'node:assert/strict';
import test from 'node:test';
import { ReceiptAnomalyAuditor, summarizeAnomalies } from '../src/lib/receipt-auditor.ts';
import type { PaymentProofRecord } from '../src/types/proof.ts';

const PAYER = '0x1111111111111111111111111111111111111111';
const PAY_TO = '0x2222222222222222222222222222222222222222';
const NONCE = `0x${'ab'.repeat(32)}`;

const record = (id: string, timestamp: string, extra: Partial<PaymentProofRecord> = {}): PaymentProofRecord => ({
  id, timestamp, serviceName: 'demo', serviceDisplayName: 'Demo', endpointPath: '/v1/demo', httpMethod: 'POST',
  network: 'eip155:2368', tokenSymbol: 'pieUSD', tokenAddress: '0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A',
  amountFormatted: '0.01 pieUSD', amountRaw: '10000000000000000', payerAddress: PAYER, payToAddress: PAY_TO,
  status: 'settled', txHash: `0x${'cd'.repeat(32)}`, responseStatus: 200,
  eip3009Details: { from: PAYER, to: PAY_TO, value: '10000000000000000', validAfter: 0, validBefore: 2_000_000_000, nonce: NONCE },
  ...extra,
});

test('a reused nonce is reported on the later record, pointing back to the first use', () => {
  const first = record('first-use', '2026-11-20T10:00:00.000Z');
  const replay = record('replay', '2026-11-29T10:00:00.000Z');
  // The proof log hands records to the auditor newest first.
  for (const proofs of [[replay, first], [first, replay]]) {
    const { anomalies } = new ReceiptAnomalyAuditor().auditBatch(proofs);
    assert.equal(anomalies.length, 1);
    assert.equal(anomalies[0].proofId, 'replay');
    assert.equal(anomalies[0].result.code, 'REPLAYED_NONCE');
    assert.match(anomalies[0].result.description, /in record first-use/);
  }
});

test('anomalies come back in the order the records were given', () => {
  const a = record('a', '2026-11-20T10:00:00.000Z');
  const b = record('b', '2026-11-21T10:00:00.000Z');
  const c = record('c', '2026-11-22T10:00:00.000Z');
  const { anomalies } = new ReceiptAnomalyAuditor().auditBatch([c, b, a]);
  assert.deepEqual(anomalies.map((x) => x.proofId), ['c', 'b']);
});

test('a 502 abort that carries a transaction hash is its own critical finding, not a replay', () => {
  const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const aborted = record('aborted', future, { status: 'aborted_502', responseStatus: 502, eip3009Details: undefined });
  const { anomalies } = new ReceiptAnomalyAuditor().auditBatch([aborted]);
  assert.equal(anomalies.length, 1);
  // Also has a future timestamp; the warning must not hide the critical breach.
  assert.equal(anomalies[0].result.code, 'STATUS_INVARIANT_VIOLATION');
  assert.equal(anomalies[0].result.severity, 'CRITICAL');
});

test('the banner counts flagged records by severity with correct plurals', () => {
  const crit = { result: { hasAnomaly: true, code: 'REPLAYED_NONCE' as const, severity: 'CRITICAL' as const, description: '' } };
  const warn = { result: { ...crit.result, code: 'TIMESTAMP_OUT_OF_BOUNDS' as const, severity: 'WARNING' as const } };
  assert.equal(summarizeAnomalies([]), 'No anomalies detected in stored receipts');
  assert.equal(summarizeAnomalies([warn]), '1 record flagged (1 warning). Each flagged record is marked below.');
  assert.equal(summarizeAnomalies([crit, warn, warn]), '3 records flagged (1 critical, 2 warnings). Each flagged record is marked below.');
});
