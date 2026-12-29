import assert from 'node:assert/strict';
import test from 'node:test';
import {
  attestBridgeFulfillment,
  createBridgeIntent,
  KITE_TESTNET_CHAIN_ID,
} from '../src/lib/cross-chain-settlement-bridge.js';

const token = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' as const;
const recipient = '0x1111111111111111111111111111111111111111' as const;
const relayer = '0x2222222222222222222222222222222222222222' as const;
const zeroAddress = '0x0000000000000000000000000000000000000000' as const;
const txHash = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcdefabcd' as const;
const zeroTxHash = ('0x' + '0'.repeat(64)) as `0x${string}`;

function pendingIntent() {
  return createBridgeIntent({
    sourceChainId: 1,
    sourceToken: token,
    sourceAmountWei: 100_000_000n,
    destinationRecipient: recipient,
    nonce: 42n,
    timestamp: 1000,
  });
}

test('rejects zero source tokens and recipients when creating bridge intents', () => {
  assert.throws(() => createBridgeIntent({
    sourceChainId: 1,
    sourceToken: zeroAddress,
    sourceAmountWei: 100n,
    destinationRecipient: recipient,
    timestamp: 1000,
  }), /source token address/i);
  assert.throws(() => createBridgeIntent({
    sourceChainId: 1,
    sourceToken: token,
    sourceAmountWei: 100n,
    destinationRecipient: zeroAddress,
    timestamp: 1000,
  }), /recipient address/i);
});

test('rejects zero relayers and zero destination transaction hashes when attesting', () => {
  const intent = pendingIntent();
  const proof = {
    relayerAddress: relayer,
    destinationTxHash: txHash,
    destinationChainId: KITE_TESTNET_CHAIN_ID,
    destinationRecipient: recipient,
    destinationAmountWei: intent.minDestinationAmountWei,
    timestamp: 2000,
  };
  assert.throws(() => attestBridgeFulfillment(
    intent,
    { ...proof, relayerAddress: zeroAddress },
    () => true,
  ), /relayer address/i);
  for (const hash of [zeroTxHash, '0x1234', undefined]) {
    assert.throws(() => attestBridgeFulfillment(
      intent,
      { ...proof, destinationTxHash: hash as `0x${string}` },
      () => true,
    ), /destination proof/i);
  }
});

test('rejects non-bigint destination amounts before settlement', () => {
  const intent = pendingIntent();
  assert.throws(() => attestBridgeFulfillment(
    intent,
    {
      relayerAddress: relayer,
      destinationTxHash: txHash,
      destinationChainId: KITE_TESTNET_CHAIN_ID,
      destinationRecipient: recipient,
      destinationAmountWei: String(intent.minDestinationAmountWei) as unknown as bigint,
      timestamp: 2000,
    },
    () => true,
  ), /destination proof/i);
});
