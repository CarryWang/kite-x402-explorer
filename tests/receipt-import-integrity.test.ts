import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildVerifiableReceipt,
  parseAndValidateReceipt,
} from '../src/lib/receipt-exporter.js';
import type { PaymentProofRecord } from '../src/types/proof.js';

const PAYER = `0x${'11'.repeat(20)}` as const;
const PAYEE = `0x${'22'.repeat(20)}` as const;
const OTHER = `0x${'33'.repeat(20)}` as const;
const TOKEN = `0x${'44'.repeat(20)}` as const;
const TX_HASH = `0x${'ab'.repeat(32)}` as const;
const OTHER_TX = `0x${'cd'.repeat(32)}` as const;

const settledProof: PaymentProofRecord = {
  id: 'prf_integrity_1',
  timestamp: '2026-12-27T10:00:00Z',
  serviceName: 'weather',
  serviceDisplayName: 'Weather Oracle',
  endpointPath: '/v1/forecast',
  httpMethod: 'POST',
  network: 'eip155:2368',
  tokenSymbol: 'pieUSD',
  tokenAddress: TOKEN,
  amountFormatted: '0.005 pieUSD',
  amountRaw: '5000000000000000',
  payerAddress: PAYER,
  payToAddress: PAYEE,
  source: 'reported',
  status: 'settled',
  txHash: TX_HASH,
  responseStatus: 200,
};

test('parseAndValidateReceipt rejects tampered payment fields when verification.receiptDigest does not match', () => {
  const canonical = buildVerifiableReceipt(settledProof);
  assert.equal(parseAndValidateReceipt(canonical).valid, true);

  const tamperedCases = [
    { ...canonical, receiptId: 'prf_forged' },
    { ...canonical, payment: { ...canonical.payment, amountRaw: '999999999999999999' } },
    { ...canonical, payment: { ...canonical.payment, payer: OTHER } },
    { ...canonical, payment: { ...canonical.payment, payTo: OTHER } },
    {
      ...canonical,
      payment: {
        ...canonical.payment,
        settlement: {
          ...canonical.payment.settlement,
          txHash: OTHER_TX,
          explorerUrl: `https://testnet.kitescan.ai/tx/${OTHER_TX}`,
        },
      },
    },
    {
      ...canonical,
      verification: { ...canonical.verification, receiptDigest: '0x1234' },
    },
  ];

  for (const tampered of tamperedCases) {
    const result = parseAndValidateReceipt(tampered);
    assert.equal(result.valid, false);
    assert.match(result.errors.join(' '), /digest/i);
  }
});

test('parseAndValidateReceipt rejects spoofed explorer URLs, chain names, facilitators, and clientVerified claims', () => {
  const canonical = buildVerifiableReceipt(settledProof);

  const spoofedExplorer = {
    ...canonical,
    payment: {
      ...canonical.payment,
      settlement: {
        ...canonical.payment.settlement,
        explorerUrl: `https://phishing.example/tx/${TX_HASH}`,
      },
    },
  };
  assert.equal(parseAndValidateReceipt(spoofedExplorer).valid, false);
  assert.match(parseAndValidateReceipt(spoofedExplorer).errors.join(' '), /explorerUrl/i);

  const wrongChainName = {
    ...canonical,
    payment: { ...canonical.payment, chainName: 'Kite Mainnet' },
  };
  assert.equal(parseAndValidateReceipt(wrongChainName).valid, false);
  assert.match(parseAndValidateReceipt(wrongChainName).errors.join(' '), /chainName/i);

  const wrongFacilitator = {
    ...canonical,
    payment: {
      ...canonical.payment,
      settlement: {
        ...canonical.payment.settlement,
        facilitator: 'https://evil-facilitator.example/v2',
      },
    },
  };
  assert.equal(parseAndValidateReceipt(wrongFacilitator).valid, false);
  assert.match(parseAndValidateReceipt(wrongFacilitator).errors.join(' '), /facilitator/i);

  const fakeClientVerified = {
    ...canonical,
    verification: { ...canonical.verification, clientVerified: true },
  };
  assert.equal(parseAndValidateReceipt(fakeClientVerified).valid, false);
  assert.match(parseAndValidateReceipt(fakeClientVerified).errors.join(' '), /client verification/i);
});

test('array or primitive nested envelope fields and null build inputs fail cleanly', () => {
  const canonical = buildVerifiableReceipt({
    ...settledProof,
    source: 'simulation',
    status: 'simulated',
    txHash: undefined,
  });

  for (const malformed of [
    { $schema: canonical.$schema, protocol: null, service: null, payment: null },
    { ...canonical, service: [] },
    { ...canonical, payment: [] },
    { ...canonical, protocol: [] },
    { ...canonical, verification: [] },
    { ...canonical, verification: 'trusted' },
    { ...canonical, payment: { ...canonical.payment, settlement: [] } },
    { ...canonical, payment: { ...canonical.payment, authorization: [] } },
  ]) {
    const res = parseAndValidateReceipt(malformed);
    assert.equal(res.valid, false);
  }

  assert.throws(() => buildVerifiableReceipt(null as unknown as PaymentProofRecord), /Unsupported receipt network/);
});
