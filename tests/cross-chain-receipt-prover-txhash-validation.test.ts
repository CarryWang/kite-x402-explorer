import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CrossChainReceiptProver,
  type PaymentReceipt,
  type ReceiptReplayStore,
  type TrustedReceiptReader,
} from '../src/lib/cross-chain-receipt-prover.js';

const validReceipt: PaymentReceipt = {
  chainId: 2368,
  txHash: '0x' + 'a'.repeat(64),
  blockNumber: 123456,
  payer: '0x1111111111111111111111111111111111111111',
  recipient: '0x2222222222222222222222222222222222222222',
  amount: 1000000n,
  tokenAddress: '0x3333333333333333333333333333333333333333',
  timestamp: 1000,
};

const reader: TrustedReceiptReader = {
  readConfirmedReceipt: async () => validReceipt,
};
const replayStore: ReceiptReplayStore = {
  claim: async () => true,
};

test('malformed transaction hashes are rejected instead of throwing', async () => {
  const prover = new CrossChainReceiptProver(reader, replayStore);
  for (const txHash of [undefined, null, 42, {}, '0x1234']) {
    const result = await prover.verifyReceipt(
      { ...validReceipt, txHash: txHash as unknown as string },
      [2368],
      3600,
      1100,
    );
    assert.equal(result.isValid, false, JSON.stringify(txHash));
    assert.equal(result.reason, 'Invalid transaction hash format', JSON.stringify(txHash));
  }
});

test('receipt IDs tolerate malformed hashes and stay deterministic for valid ones', () => {
  const prover = new CrossChainReceiptProver(reader, replayStore);
  assert.equal(prover.generateReceiptId(validReceipt), `2368:${'0x' + 'a'.repeat(64)}`);
  assert.equal(
    prover.generateReceiptId({ ...validReceipt, txHash: undefined as unknown as string }),
    '2368:',
  );
});
