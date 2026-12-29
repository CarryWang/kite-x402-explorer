import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CrossChainReceiptProver,
  type PaymentReceipt,
  type ReceiptReplayStore,
  type TrustedReceiptReader,
} from '../src/lib/cross-chain-receipt-prover.js';

const receipt: PaymentReceipt = {
  chainId: 2368,
  txHash: `0x${'a'.repeat(64)}`,
  blockNumber: 123456,
  payer: `0x${'11'.repeat(20)}`,
  recipient: `0x${'22'.repeat(20)}`,
  amount: 1_000_000n,
  tokenAddress: `0x${'33'.repeat(20)}`,
  timestamp: 1000,
};

function replayStore() {
  let claims = 0;
  const store: ReceiptReplayStore = {
    claim: async () => {
      claims++;
      return true;
    },
  };
  return { store, getClaims: () => claims };
}

test('malformed trusted-reader responses are rejected instead of throwing', async () => {
  const malformed = [
    {},
    { ...receipt, txHash: null },
    { ...receipt, payer: 42 },
    { ...receipt, recipient: undefined },
    { ...receipt, tokenAddress: { address: receipt.tokenAddress } },
    { ...receipt, amount: '1000000' },
  ];
  for (const record of malformed) {
    const reader: TrustedReceiptReader = {
      readConfirmedReceipt: async () => record as unknown as PaymentReceipt,
    };
    const replay = replayStore();
    const prover = new CrossChainReceiptProver(reader, replay.store);
    const result = await prover.verifyReceipt(receipt, [2368], 3600, 1100);
    assert.equal(result.isValid, false);
    assert.equal(result.reason, 'No matching confirmed on-chain payment');
    assert.equal(replay.getClaims(), 0);
  }
});

test('matching confirmed receipt remains valid after malformed responses', async () => {
  const reader: TrustedReceiptReader = {
    readConfirmedReceipt: async () => ({ ...receipt }),
  };
  const replay = replayStore();
  const prover = new CrossChainReceiptProver(reader, replay.store);
  const result = await prover.verifyReceipt(receipt, [2368], 3600, 1100);
  assert.equal(result.isValid, true);
  assert.equal(replay.getClaims(), 1);
});
