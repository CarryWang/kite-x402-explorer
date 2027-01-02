import test from 'node:test';
import assert from 'node:assert/strict';
import {
  hashReceipt,
  calculateNetBalances,
  createSettlementBundle,
  type BundledReceipt,
} from '../src/lib/batch-settlement-bundler.js';

const TOKEN = '0x1111111111111111111111111111111111111111' as `0x${string}`;
const PAYER = '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' as `0x${string}`;
const RECIPIENT = '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' as `0x${string}`;
const ZERO = '0x0000000000000000000000000000000000000000' as `0x${string}`;
const NONCE = `0x${'0'.repeat(63)}1` as `0x${string}`;
const SIGNATURE = `0x${'11'.repeat(65)}` as `0x${string}`;

function receipt(overrides: Partial<BundledReceipt> = {}): BundledReceipt {
  return {
    receiptId: 'rcpt-1',
    payer: PAYER,
    recipient: RECIPIENT,
    tokenAddress: TOKEN,
    amount: 1000n,
    nonce: NONCE,
    signature: SIGNATURE,
    timestamp: 1700000000000,
    ...overrides,
  };
}

test('hashReceipt rejects zero payer, recipient, and token addresses', () => {
  for (const field of ['payer', 'recipient', 'tokenAddress'] as const) {
    assert.throws(() => hashReceipt(receipt({ [field]: ZERO })), /Invalid/);
  }
});

test('calculateNetBalances validates addresses and amounts before netting', () => {
  for (const field of ['payer', 'recipient', 'tokenAddress'] as const) {
    assert.throws(() => calculateNetBalances([receipt({ [field]: ZERO })]), /Invalid/);
    assert.throws(() => calculateNetBalances([receipt({ [field]: 'not-an-address' as `0x${string}` })]), /Invalid/);
  }
  for (const amount of [0n, -1n, '1000' as unknown as bigint]) {
    assert.throws(() => calculateNetBalances([receipt({ amount })]), /strictly positive/);
  }
  assert.throws(() => calculateNetBalances([null as unknown as BundledReceipt]), /Invalid receipt payload/);
  assert.throws(() => calculateNetBalances(null as unknown as BundledReceipt[]), /must be an array/);
});

test('createSettlementBundle rejects zero addresses and non-array receipts', () => {
  assert.throws(
    () => createSettlementBundle({
      bundleId: 'bundle-zero-token',
      tokenAddress: ZERO,
      receipts: [receipt({ tokenAddress: TOKEN })],
      verifyReceiptAuthorization: () => true,
    }),
    /Invalid bundle token address/,
  );
  assert.throws(
    () => createSettlementBundle({
      bundleId: 'bundle-zero-payer',
      tokenAddress: TOKEN,
      receipts: [receipt({ payer: ZERO })],
      verifyReceiptAuthorization: () => true,
    }),
    /Invalid payer address/,
  );
  assert.throws(
    () => createSettlementBundle({
      bundleId: 'bundle-bad-receipts',
      tokenAddress: TOKEN,
      receipts: {} as unknown as BundledReceipt[],
      verifyReceiptAuthorization: () => true,
    }),
    /empty settlement bundle/,
  );
});
