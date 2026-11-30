import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
const C = `0x${'33'.repeat(20)}` as const;
import {
  createSettlementBundle,
  computeReceiptMerkleRoot,
  hashReceipt,
} from '../src/lib/batch-settlement-bundler.js';
const make = (id: string, amount: bigint) => ({
  receiptId: id,
  payer: A,
  recipient: B,
  tokenAddress: C,
  amount,
  nonce: `0x${id === 'one' ? '11'.repeat(32) : '22'.repeat(32)}` as const,
  signature: '0x1234' as const,
  timestamp: 1000,
});
test('bundle commitment and accounting use the receipt that was authorized', () => {
  const original = make('one', 10n);
  const bundle = createSettlementBundle({
    bundleId: 'b',
    receipts: [original],
    tokenAddress: C,
    verifyReceiptAuthorization: (checked) => {
      checked.amount = 999n;
      return true;
    },
  });
  assert.equal(bundle.totalVolume, 10n);
  assert.equal(bundle.receipts[0].amount, 10n);
  assert.equal(
    bundle.merkleRoot,
    computeReceiptMerkleRoot([hashReceipt(original)])
  );
});
test('callback-time additions to the caller array cannot join the accepted bundle', () => {
  const receipts = [make('one', 10n)];
  let first = true;
  const bundle = createSettlementBundle({
    bundleId: 'b',
    receipts,
    tokenAddress: C,
    verifyReceiptAuthorization: () => {
      if (first) {
        first = false;
        receipts.push(make('two', 20n));
      }
      return true;
    },
  });
  assert.equal(bundle.receiptCount, 1);
  assert.equal(bundle.totalVolume, 10n);
  assert.equal(bundle.netTransfers.length, 1);
});
