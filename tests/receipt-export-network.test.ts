import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
const C = `0x${'33'.repeat(20)}` as const;
import { buildVerifiableReceipt } from '../src/lib/receipt-exporter.js';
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
test('unknown and prototype property networks cannot inherit Kite export metadata', () => {
  for (const network of ['eip155:1', '__proto__', 'constructor', ''])
    assert.throws(() => buildVerifiableReceipt(proof(network)));
});
test('both supported Kite networks retain their own chain names', () => {
  assert.equal(
    buildVerifiableReceipt(proof('eip155:2368')).payment.chainName,
    'Kite Testnet'
  );
  assert.equal(
    buildVerifiableReceipt(proof('eip155:2366')).payment.chainName,
    'Kite Mainnet'
  );
});
