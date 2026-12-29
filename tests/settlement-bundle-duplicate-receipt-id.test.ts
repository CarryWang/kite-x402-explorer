import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSettlementBundle,
  generateReceiptProof,
  type BundledReceipt,
} from '../src/lib/batch-settlement-bundler.js';

const TOKEN = '0x1111111111111111111111111111111111111111' as `0x${string}`;
const PAYER = '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' as `0x${string}`;
const RECIPIENT = '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' as `0x${string}`;

function receipt(receiptId: string, nonce: string, amount = 1000000n): BundledReceipt {
  return {
    receiptId,
    payer: PAYER,
    recipient: RECIPIENT,
    tokenAddress: TOKEN,
    amount,
    nonce: nonce as `0x${string}`,
    signature:
      '0x3045022100e4785dbd80bb9f8b000000000000000000000000000000000000000000000000022066c6b3e400000000000000000000000000000000000000000000000000000001',
    timestamp: 1700000000000,
  };
}

function bundle(receipts: BundledReceipt[]) {
  return createSettlementBundle({
    bundleId: 'receipt-id-bundle',
    tokenAddress: TOKEN,
    receipts,
    verifyReceiptAuthorization: () => true,
  });
}

test('createSettlementBundle rejects duplicate receipt IDs', () => {
  assert.throws(
    () => bundle([
      receipt('same-receipt', '0x01', 10n),
      receipt('same-receipt', '0x02', 99n),
    ]),
    /Duplicate receipt ID detected within bundle: same-receipt/,
  );
});

test('createSettlementBundle rejects blank or non-string receipt IDs', () => {
  assert.throws(() => bundle([receipt('', '0x01')]), /Invalid receipt ID/);
  assert.throws(() => bundle([receipt('   ', '0x01')]), /Invalid receipt ID/);
  assert.throws(
    () => bundle([{ ...receipt('r1', '0x01'), receiptId: undefined as unknown as string }]),
    /Invalid receipt ID/,
  );
});

test('createSettlementBundle still accepts distinct receipt IDs and proves each one', () => {
  const created = bundle([
    receipt('r1', '0x01', 10n),
    receipt('r2', '0x02', 99n),
  ]);
  assert.equal(created.receiptCount, 2);
  assert.equal(generateReceiptProof('r1', created).receipt.amount, 10n);
  assert.equal(generateReceiptProof('r2', created).receipt.amount, 99n);
});
