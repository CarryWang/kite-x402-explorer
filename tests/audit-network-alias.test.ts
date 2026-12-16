import test from 'node:test';
import assert from 'node:assert/strict';
import { ReceiptAnomalyAuditor } from '../src/lib/receipt-auditor.js';

const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
const C = `0x${'33'.repeat(20)}` as const;

const proof = (id: string, network: string) => ({
  id,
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
  eip3009Details: { from: A, to: B, value: '100000', validAfter: 0, validBefore: 9999999999, nonce: `0x${'ab'.repeat(32)}` },
});

test('a nonce reused under a network alias is still a replay', () => {
  // KITE_CHAINS accepts "testnet" for eip155:2368, so both spellings are the same chain.
  const auditor = new ReceiptAnomalyAuditor();
  assert.equal(auditor.auditSingle(proof('first', 'eip155:2368')).hasAnomaly, false);
  const second = auditor.auditSingle(proof('second', 'testnet'));
  assert.equal(second.code, 'REPLAYED_NONCE');
});

test('the same nonce on mainnet and testnet is not a replay', () => {
  const auditor = new ReceiptAnomalyAuditor();
  auditor.auditSingle(proof('first', 'eip155:2366'));
  assert.equal(auditor.auditSingle(proof('second', 'testnet')).hasAnomaly, false);
});
