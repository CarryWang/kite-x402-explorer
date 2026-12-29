import assert from 'node:assert/strict';
import test from 'node:test';
import { ReceiptAnomalyAuditor } from '../src/lib/receipt-auditor.js';
import { buildVerifiableReceipt } from '../src/lib/receipt-exporter.js';
import type { PaymentProofRecord } from '../src/types/proof.js';

const A = `0x${'11'.repeat(20)}`;
const B = `0x${'22'.repeat(20)}`;
const txHash = `0x${'ab'.repeat(32)}`;

const proof = (overrides: Partial<PaymentProofRecord> = {}): PaymentProofRecord => ({
  id: 'proof',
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
  ...overrides,
});

test('a simulated or expired authorization cannot carry on-chain settlement evidence', () => {
  for (const status of ['simulated', 'expired_sig'] as const) {
    const result = new ReceiptAnomalyAuditor().auditSingle(proof({ status, txHash }));
    assert.equal(result.hasAnomaly, true, status);
    assert.equal(result.code, 'STATUS_INVARIANT_VIOLATION', status);
    assert.equal(result.severity, 'CRITICAL', status);
    assert.throws(() => buildVerifiableReceipt(proof({ status, txHash })), /transaction hash/i);
  }
});

test('valid statuses with matching transaction evidence remain clean', () => {
  const auditor = new ReceiptAnomalyAuditor();
  assert.equal(auditor.auditSingle(proof()).hasAnomaly, false);
  assert.equal(auditor.auditSingle(proof({ status: 'expired_sig' })).hasAnomaly, false);
  assert.equal(auditor.auditSingle(proof({ status: 'settled', txHash })).hasAnomaly, false);
  assert.equal(auditor.auditSingle(proof({ status: 'failed', txHash })).hasAnomaly, false);
});
