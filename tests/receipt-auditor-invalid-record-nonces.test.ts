import assert from 'node:assert/strict';
import test from 'node:test';
import { ReceiptAnomalyAuditor } from '../src/lib/receipt-auditor.js';
import type { PaymentProofRecord } from '../src/types/proof.js';

const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
const NONCE = `0x${'ab'.repeat(32)}` as const;
const txHash = `0x${'cd'.repeat(32)}` as const;

const proof = (id: string, overrides: Partial<PaymentProofRecord> = {}): PaymentProofRecord => ({
  id,
  timestamp: new Date().toISOString(),
  serviceName: 'service',
  serviceDisplayName: 'Service',
  endpointPath: '/tool',
  httpMethod: 'GET',
  network: 'eip155:2368',
  tokenSymbol: 'pieUSD',
  tokenAddress: A,
  amountFormatted: '0.1 pieUSD',
  amountRaw: '100000',
  payerAddress: A,
  payToAddress: B,
  status: 'simulated',
  responseStatus: 200,
  eip3009Details: {
    from: A,
    to: B,
    value: '100000',
    validAfter: 0,
    validBefore: 9999999999,
    nonce: NONCE,
  },
  ...overrides,
});

test('a record violating the status invariant does not reserve its nonce for later audits', () => {
  const auditor = new ReceiptAnomalyAuditor();
  const invalid = auditor.auditSingle(proof('invalid', { status: 'simulated', txHash }));
  assert.equal(invalid.code, 'STATUS_INVARIANT_VIOLATION');

  const valid = auditor.auditSingle(proof('valid'));
  assert.equal(valid.hasAnomaly, false);
  assert.equal(valid.code, 'NONE');
});

test('invalid status records do not pollute batch replay findings while real replays are still flagged', () => {
  const now = Date.now();
  const invalid = proof('invalid', { timestamp: new Date(now - 120_000).toISOString(), status: 'expired_sig', txHash });
  const firstValid = proof('first', { timestamp: new Date(now - 60_000).toISOString() });
  const replay = proof('replay', { timestamp: new Date(now).toISOString() });

  const clean = new ReceiptAnomalyAuditor().auditBatch([firstValid, invalid]);
  assert.deepEqual(clean.anomalies.map((item) => [item.proofId, item.result.code]), [
    ['invalid', 'STATUS_INVARIANT_VIOLATION'],
  ]);

  const { anomalies } = new ReceiptAnomalyAuditor().auditBatch([replay, firstValid]);
  assert.deepEqual(anomalies.map((item) => [item.proofId, item.result.code]), [
    ['replay', 'REPLAYED_NONCE'],
  ]);
});
