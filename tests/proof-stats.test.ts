import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPaymentTotal, paymentStats } from '../src/lib/proof-stats.js';
import { KITE_MAINNET, KITE_TESTNET } from '../src/types/kite.js';
import type { PaymentProofRecord } from '../src/types/proof.js';

const address = '0x' + 'ab'.repeat(20);
const receipt: PaymentProofRecord = {
  id: 'r', timestamp: '2026-12-01T00:00:00Z', serviceName: 'stock', serviceDisplayName: 'Stock',
  endpointPath: '/', httpMethod: 'GET', network: KITE_MAINNET.network, tokenSymbol: 'USDC.e',
  tokenAddress: KITE_MAINNET.assetAddress, amountFormatted: 'ignored', amountRaw: '1',
  payerAddress: address, payToAddress: address, status: 'settled', responseStatus: 200,
  txHash: '0x' + '11'.repeat(32),
};

test('success rates separate reported and simulated attempts, excluding inconsistent evidence', () => {
  const attempt = { ...receipt, txHash: undefined };
  const stats = paymentStats([
    receipt, { ...attempt, status: 'expired_sig' }, { ...attempt, status: 'failed' },
    { ...attempt, status: 'simulated' },
    { ...attempt, source: 'simulation', status: 'aborted_502', responseStatus: 502 },
    { ...receipt, source: 'simulation' }, { ...receipt, responseStatus: 500 },
  ]);
  assert.equal(stats.excluded, 2);
  assert.equal(stats.reported.attempts, 3);
  assert.equal(stats.simulation.attempts, 2);
  for (const group of [stats.reported, stats.simulation]) {
    assert.equal(group.successes, 1);
    assert.deepEqual([...group.totals.values()], [1n]);
  }
});

test('exact totals normalize network aliases and address case but separate chains and contracts', () => {
  const { reported } = paymentStats([
    { ...receipt, amountRaw: '9007199254740993000000' },
    { ...receipt, network: 'mainnet', tokenAddress: receipt.tokenAddress.toLowerCase() },
    { ...receipt, network: 'testnet', tokenAddress: KITE_TESTNET.assetAddress },
    { ...receipt, tokenAddress: address },
    { ...receipt, network: 'testnet', tokenAddress: address },
  ]);
  assert.deepEqual(Array.from(reported.totals, ([key, raw]) => formatPaymentTotal(key, raw)), [
    '9007199254740993.000001 USDC.e · mainnet', '0.000000000000000001 pieUSD · testnet',
    `1 base units · ${address} · mainnet`, `1 base units · ${address} · testnet`,
  ]);
});
