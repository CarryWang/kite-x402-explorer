import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
const C = `0x${'33'.repeat(20)}` as const;
import {
  createSettlementBundle,
  executeSettlementBundle,
  computeReceiptMerkleRoot,
  hashReceipt,
  type SettlementBundle,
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
const txHash = `0x${'ab'.repeat(32)}` as const;

test('settlement confirmation cannot rewrite the accepted receipts or caller bundle', () => {
  const bundle = createSettlementBundle({
    bundleId: 'settle-snapshot',
    receipts: [make('one', 10n)],
    tokenAddress: C,
    verifyReceiptAuthorization: () => true,
  });
  const originalRoot = bundle.merkleRoot;
  let observedAmount: bigint | undefined;
  let observedStatus: SettlementBundle['status'] | undefined;
  const registry = new Set<string>();
  const { settledBundle, newlySettledNonces } = executeSettlementBundle(bundle, txHash, registry, (checked) => {
    observedAmount = checked.receipts[0].amount;
    observedStatus = checked.status;
    checked.status = 'settled';
    checked.receipts[0].amount = 999n;
    checked.merkleRoot = computeReceiptMerkleRoot([hashReceipt(checked.receipts[0])]);
    return true;
  });

  assert.equal(observedAmount, 10n);
  assert.equal(observedStatus, 'pending');
  assert.equal(settledBundle.receipts[0].amount, 10n);
  assert.equal(settledBundle.merkleRoot, originalRoot);
  assert.equal(settledBundle.status, 'settled');
  assert.equal(bundle.status, 'pending');
  assert.equal(bundle.receipts[0].amount, 10n);
  assert.equal(bundle.merkleRoot, originalRoot);
  assert.equal(newlySettledNonces.length, 1);
  assert.equal(registry.size, 1);
});

test('invalid or replayed bundles fail before the on-chain confirmation callback runs', () => {
  const tampered = createSettlementBundle({
    bundleId: 'tampered',
    receipts: [make('one', 10n)],
    tokenAddress: C,
    verifyReceiptAuthorization: () => true,
  });
  tampered.receipts[0].amount = 50n;
  let confirmations = 0;
  assert.throws(
    () => executeSettlementBundle(tampered, txHash, new Set(), () => { confirmations++; return true; }),
    /Merkle root/,
  );
  assert.equal(confirmations, 0);

  const original = createSettlementBundle({
    bundleId: 'replayed',
    receipts: [make('two', 20n)],
    tokenAddress: C,
    verifyReceiptAuthorization: () => true,
  });
  const registry = new Set<string>();
  const settled = executeSettlementBundle(original, txHash, registry, () => true);
  assert.throws(
    () => executeSettlementBundle(original, txHash, registry, () => { confirmations++; return true; }),
    /replay/i,
  );
  assert.equal(confirmations, 0);
  assert.equal(settled.newlySettledNonces.length, 1);
  assert.equal(registry.size, 1);
});
