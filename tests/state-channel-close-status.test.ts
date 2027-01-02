import assert from 'node:assert/strict';
import test from 'node:test';
import {
  generateCloseProof,
  openStateChannel,
  updateChannelState,
  type StateChannelConfig,
} from '../src/lib/p2p-state-channel.js';

const sender = `0x${'11'.repeat(20)}` as const;
const receiver = `0x${'22'.repeat(20)}` as const;

function openAndUpdate() {
  const channel = openStateChannel(
    { sender, receiver, depositAmountWei: 100n, timestamp: 1000 },
    () => true,
  );
  const updated = updateChannelState(channel, 40n, 1001);
  return updated;
}

test('settled and disputed channels cannot produce another closing payout proof', () => {
  const { channel, update } = openAndUpdate();
  for (const status of ['settled', 'disputed'] as const) {
    let verified = 0;
    const closed = { ...channel, status } as StateChannelConfig;
    assert.throws(
      () => generateCloseProof(closed, update, () => {
        verified++;
        return true;
      }),
      new RegExp(`status.*${status}`, 'i'),
    );
    assert.equal(verified, 0, `${status} channel must not reach the verifier`);
  }
});

test('open and closing channels keep generating exact closing proofs', () => {
  const { channel, update } = openAndUpdate();
  for (const candidate of [channel, { ...channel, status: 'closing' as const }]) {
    const proof = generateCloseProof(candidate, update, () => true);
    assert.equal(proof.paymentToReceiverWei, 40n);
    assert.equal(proof.refundToSenderWei, 60n);
  }
});
