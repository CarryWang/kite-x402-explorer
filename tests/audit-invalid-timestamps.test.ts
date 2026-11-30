import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
const C = `0x${'33'.repeat(20)}` as const;
import { ReceiptAnomalyAuditor } from '../src/lib/receipt-auditor.js';
const proof = (network = 'eip155:2368') => ({
  id: 'proof',
  timestamp: new Date().toISOString(),
  serviceName: 'service',
  serviceDisplayName: 'Service',
  endpointPath: '/tool',
  httpMethod: 'GET',
  network,
  tokenSymbol: 'pieUSD',
  tokenAddress: C,
  amountFormatted: '0.1',
  amountRaw: '100000',
  payerAddress: A,
  payToAddress: B,
  status: 'simulated' as const,
  responseStatus: 200,
  eip3009Details: {
    from: A,
    to: B,
    value: '100000',
    validAfter: 0,
    validBefore: 9999999999,
    nonce: `0x${'ab'.repeat(32)}`,
  },
});
test('invalid date strings cannot receive an anomaly-free audit result', () => {
  const result = new ReceiptAnomalyAuditor().auditSingle({
    ...proof(),
    timestamp: 'not-a-date',
  });
  assert.equal(result.hasAnomaly, true);
  assert.equal(result.code, 'TIMESTAMP_OUT_OF_BOUNDS');
});
test('invalid or future temporal evidence cannot poison the next valid nonce audit', () => {
  for (const timestamp of [
    'not-a-date',
    new Date(Date.now() + 3600000).toISOString(),
  ]) {
    const auditor = new ReceiptAnomalyAuditor();
    assert.equal(
      auditor.auditSingle({ ...proof(), id: 'bad', timestamp }).hasAnomaly,
      true
    );
    assert.equal(
      auditor.auditSingle({ ...proof(), id: 'valid' }).hasAnomaly,
      false
    );
  }
});
