import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSettlementBundle,
  type BundledReceipt,
} from '../src/lib/batch-settlement-bundler.js';

const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
const C = `0x${'33'.repeat(20)}` as const;

const receipt: BundledReceipt = {
  receiptId: 'one',
  payer: A,
  recipient: B,
  tokenAddress: C,
  amount: 10n,
  nonce: `0x${'11'.repeat(32)}`,
  signature: '0x1234',
  timestamp: 1000,
};

test('bundle authorization requires a literal true from the verifier', () => {
  for (const verifier of [
    () => Promise.resolve(true),
    () => 'approved',
    () => 1,
  ]) {
    assert.throws(
      () => createSettlementBundle({
        bundleId: 'sync-verifier',
        receipts: [receipt],
        tokenAddress: C,
        verifyReceiptAuthorization: verifier as unknown as () => boolean,
      }),
      /authorization rejected/
    );
  }
});
