import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
const C = `0x${'33'.repeat(20)}` as const;
import { CrossChainReceiptProver } from '../src/lib/cross-chain-receipt-prover.js';
const make = () => ({
  chainId: 2368,
  txHash: `0x${'ab'.repeat(32)}`,
  blockNumber: 1,
  payer: A,
  recipient: B,
  amount: 10n,
  tokenAddress: C,
  timestamp: 100,
});
test('an asynchronous RPC result verifies the original receipt despite caller reuse', async () => {
  const receipt = make();
  const confirmed = { ...receipt };
  const claimed: string[] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const prover = new CrossChainReceiptProver(
    {
      readConfirmedReceipt: async () => {
        await gate;
        return confirmed;
      },
    },
    {
      claim: async (id) => {
        claimed.push(id);
        return true;
      },
    }
  );
  const pending = prover.verifyReceipt(receipt, [2368], 1000, 101);
  receipt.amount = 999n;
  receipt.txHash = `0x${'cd'.repeat(32)}`;
  release();
  const result = await pending;
  assert.equal(result.isValid, true);
  assert.equal(result.receiptId, `2368:${confirmed.txHash}`);
  assert.deepEqual(claimed, [result.receiptId]);
});
test('reader argument mutation cannot become matching evidence or consume replay state', async () => {
  let claimed = false;
  const prover = new CrossChainReceiptProver(
    {
      readConfirmedReceipt: async (checked) => {
        checked.amount = 999n;
        return checked;
      },
    },
    {
      claim: async () => {
        claimed = true;
        return true;
      },
    }
  );
  assert.equal(
    (await prover.verifyReceipt(make(), [2368], 1000, 101)).isValid,
    false
  );
  assert.equal(claimed, false);
});
