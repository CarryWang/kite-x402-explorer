import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calculateBridgeRouteQuote,
  createBridgeIntent,
  KITE_TESTNET_CHAIN_ID,
} from '../src/lib/cross-chain-settlement-bridge.js';

const token = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48' as const;
const recipient = '0x1111111111111111111111111111111111111111' as const;

test('bridge quotes reject non-bigint source amounts instead of failing during fee math', () => {
  for (const sourceAmountWei of [100, '100', 1.5, null, undefined, Number.NaN, {}]) {
    assert.throws(() => calculateBridgeRouteQuote({
      sourceChainId: 1,
      destinationChainId: KITE_TESTNET_CHAIN_ID,
      sourceAmountWei: sourceAmountWei as unknown as bigint,
    }), /source amount must be a positive bigint/i, String(sourceAmountWei));
  }
  for (const sourceAmountWei of [0n, -1n]) {
    assert.throws(() => calculateBridgeRouteQuote({
      sourceChainId: 1,
      destinationChainId: KITE_TESTNET_CHAIN_ID,
      sourceAmountWei,
    }), /source amount must be positive/i, String(sourceAmountWei));
  }
});

test('bridge intents reject non-bigint source amounts and malformed nonces before deriving an ID', () => {
  for (const sourceAmountWei of [100, '100', 1.5, null, undefined, Number.NaN, {}]) {
    assert.throws(() => createBridgeIntent({
      sourceChainId: 1,
      sourceToken: token,
      sourceAmountWei: sourceAmountWei as unknown as bigint,
      destinationRecipient: recipient,
      timestamp: 1000,
    }), /source amount must be a positive bigint/i, String(sourceAmountWei));
  }
  for (const nonce of [42, '42', null, {}]) {
    assert.throws(() => createBridgeIntent({
      sourceChainId: 1,
      sourceToken: token,
      sourceAmountWei: 100n,
      destinationRecipient: recipient,
      nonce: nonce as unknown as bigint,
      timestamp: 1000,
    }), /nonce must be a non-negative bigint/i, JSON.stringify(nonce));
  }
  assert.throws(() => createBridgeIntent({
    sourceChainId: 1,
    sourceToken: token,
    sourceAmountWei: 100n,
    destinationRecipient: recipient,
    nonce: -1n,
    timestamp: 1000,
  }), /nonce must be a non-negative bigint/i);
});

test('valid bridge quotes and intents still work with bigint amounts and nonces', () => {
  const quote = calculateBridgeRouteQuote({
    sourceChainId: 1,
    destinationChainId: KITE_TESTNET_CHAIN_ID,
    sourceAmountWei: 1_000n,
  });
  assert.equal(quote.bridgeFeeWei, 1n);
  assert.equal(quote.estimatedOutputWei, 999n);

  const intent = createBridgeIntent({
    sourceChainId: 1,
    sourceToken: token,
    sourceAmountWei: 1_000n,
    destinationRecipient: recipient,
    nonce: 0n,
    timestamp: 1000,
  });
  assert.equal(intent.nonce, 0n);
  assert.equal(intent.sourceAmountWei, 1_000n);
});
