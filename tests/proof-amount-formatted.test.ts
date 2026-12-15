import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProtocolVisualizer } from '../src/components/playground/ProtocolVisualizer.tsx';
import { formatTokenUnits, proofTokenFields } from '../src/lib/token-amount.ts';
import { proofRecordErrors } from '../src/lib/proof-schema.ts';
import { KITE_MAINNET, KITE_TESTNET } from '../src/types/kite.ts';

test('the proof record shows the challenge amount in tokens, not "<base units> raw"', () => {
  // The Playground wrote amountFormatted as `${amount} raw`, so the proof log
  // and every exported receipt read "1000000000000000 raw" for $0.001.
  assert.deepEqual(proofTokenFields('1000000000000000', KITE_TESTNET), {
    tokenSymbol: 'pieUSD',
    tokenAddress: KITE_TESTNET.assetAddress,
    amountFormatted: '0.001 pieUSD',
    amountRaw: '1000000000000000',
  });
  assert.deepEqual(proofTokenFields('500', KITE_MAINNET), {
    tokenSymbol: 'USDC.e',
    tokenAddress: KITE_MAINNET.assetAddress,
    amountFormatted: '0.0005 USDC.e',
    amountRaw: '500',
  });
});

test('formatTokenUnits is exact for every decimal place', () => {
  assert.equal(formatTokenUnits('1', 18, 'pieUSD'), '0.000000000000000001 pieUSD');
  assert.equal(formatTokenUnits('123', 6, 'USDC.e'), '0.000123 USDC.e');
  assert.equal(formatTokenUnits('1000000', 6, 'USDC.e'), '1 USDC.e');
  assert.equal(formatTokenUnits('12345678901234567890', 18, 'pieUSD'), '12.34567890123456789 pieUSD');
  assert.equal(formatTokenUnits('0', 18, 'pieUSD'), '0 pieUSD');
  assert.equal(formatTokenUnits('000250', 6, 'USDC.e'), '0.00025 USDC.e');
  assert.equal(formatTokenUnits('42', 0, 'X'), '42 X');
});

test('formatTokenUnits refuses what is not a base-unit integer', () => {
  for (const raw of ['', '-1', '1.5', '1e18', '0x10', ' 1']) assert.equal(formatTokenUnits(raw, 18, 'pieUSD'), null, raw);
  assert.equal(proofTokenFields('1.5', KITE_TESTNET).amountFormatted, '1.5 base units');
});

test('a record with the formatted amount still passes the proof schema', () => {
  const fields = proofTokenFields('1000000000000000', KITE_TESTNET);
  const record = {
    id: 'prf_live_1', timestamp: '2026-12-10T00:00:00.000Z', serviceName: 'kite-service',
    serviceDisplayName: 'Kite', endpointPath: '/v1/resource', httpMethod: 'GET', network: KITE_TESTNET.network,
    ...fields, payerAddress: '0x1111111111111111111111111111111111111111',
    payToAddress: '0x2222222222222222222222222222222222222222', status: 'simulated', responseStatus: 200,
  };
  assert.deepEqual(proofRecordErrors(record), []);
});

test('the settled Playground view still renders with the receipt actions', () => {
  const html = renderToStaticMarkup(React.createElement(ProtocolVisualizer, {
    step: 3,
    challengePayload: { x402Version: 2, accepts: [{ scheme: 'exact', network: KITE_TESTNET.network, amount: '1000000000000000', asset: KITE_TESTNET.assetAddress, payTo: '0x2222222222222222222222222222222222222222', maxTimeoutSeconds: 120 }] } as never,
    rawSignaturePayload: '',
    responseStatus: 200,
    txHash: '0x' + 'ab'.repeat(32),
    network: KITE_TESTNET.network,
  }));
  assert.match(html, /Download Receipt/);
});
