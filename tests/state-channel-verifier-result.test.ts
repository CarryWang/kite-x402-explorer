import test from 'node:test';
import assert from 'node:assert/strict';

const sender = `0x${'11'.repeat(20)}` as const;
const receiver = `0x${'22'.repeat(20)}` as const;

import {
  openStateChannel,
  updateChannelState,
  generateCloseProof,
} from '../src/lib/p2p-state-channel.js';

test('channel funding only accepts a literal true from a synchronous verifier', () => {
  const params = { sender, receiver, depositAmountWei: 100n, timestamp: 1000 };
  const asyncTrue = (async () => true) as unknown as () => boolean;
  for (const verifyFunding of [asyncTrue, () => 1 as unknown as boolean, () => 'true' as unknown as boolean]) {
    assert.throws(() => openStateChannel(params, verifyFunding), /fund/i);
  }
  assert.equal(openStateChannel(params, () => true).depositAmountWei, 100n);
});

test('closing proof only accepts a literal true from a synchronous verifier', () => {
  const opened = openStateChannel({ sender, receiver, depositAmountWei: 100n, timestamp: 1000 }, () => true);
  const { channel, update } = updateChannelState(opened, 40n, 1001);
  const asyncTrue = (async () => true) as unknown as () => boolean;
  for (const verifyState of [asyncTrue, () => 1 as unknown as boolean, () => 'true' as unknown as boolean]) {
    assert.throws(() => generateCloseProof(channel, update, verifyState), /verified/i);
  }
  const closed = generateCloseProof(channel, update, () => true);
  assert.equal(closed.paymentToReceiverWei, 40n);
  assert.equal(closed.refundToSenderWei, 60n);
});
