import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSettlementBundle,
  executeSettlementBundle,
  type BundledReceipt,
  type SettlementBundle,
} from '../src/lib/batch-settlement-bundler.js';

const TOKEN = '0x1111111111111111111111111111111111111111' as `0x${string}`;
const PAYER = '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' as `0x${string}`;
const RECIPIENT = '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' as `0x${string}`;

function receipt(): BundledReceipt {
  return {
    receiptId: 'rcpt-hash-check',
    payer: PAYER,
    recipient: RECIPIENT,
    tokenAddress: TOKEN,
    amount: 1000000n,
    nonce: '0x00000000000000000000000000000000000000000000000000000000000000aa',
    signature:
      '0x3045022100e4785dbd80bb9f8b000000000000000000000000000000000000000000000000022066c6b3e400000000000000000000000000000000000000000000000000000001',
    timestamp: 1700000000000,
  };
}

function bundle(): SettlementBundle {
  return createSettlementBundle({
    bundleId: 'hash-check-bundle',
    tokenAddress: TOKEN,
    receipts: [receipt()],
    verifyReceiptAuthorization: () => true,
  });
}

function settle(txHash: unknown) {
  return executeSettlementBundle(
    bundle(),
    txHash as `0x${string}`,
    new Set<string>(),
    () => true,
  );
}

test('executeSettlementBundle rejects non-hex settlement transaction hashes', () => {
  assert.throws(() => settle('0x' + 'zz'.repeat(32)), /Invalid settlement transaction hash/);
  assert.throws(() => settle('0x' + 'gg'.repeat(32)), /Invalid settlement transaction hash/);
});

test('executeSettlementBundle rejects the zero settlement transaction hash', () => {
  assert.throws(() => settle('0x' + '00'.repeat(32)), /Invalid settlement transaction hash/);
});

test('executeSettlementBundle rejects non-string settlement transaction hashes without throwing TypeError', () => {
  assert.throws(() => settle(123), /Invalid settlement transaction hash/);
  assert.throws(() => settle(null), /Invalid settlement transaction hash/);
});

test('executeSettlementBundle still accepts a valid hex settlement transaction hash', () => {
  const txHash = ('0x' + 'ab'.repeat(32)) as `0x${string}`;
  const upper = ('0x' + 'AB'.repeat(32)) as `0x${string}`;
  assert.equal(settle(txHash).settledBundle.settlementTxHash, txHash);
  assert.equal(settle(upper).settledBundle.status, 'settled');
});
