import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateCloseProof,
  initiateChannelClose,
  openStateChannel as openVerified,
  updateChannelState,
} from '../src/lib/p2p-state-channel.js';

const sender = `0x${'11'.repeat(20)}` as const;
const receiver = `0x${'22'.repeat(20)}` as const;
const openStateChannel = (params: Parameters<typeof openVerified>[0]) => openVerified(params, () => true);

test('state channel updates and closes cannot be dated before channel creation', () => {
  const channel = openStateChannel({ sender, receiver, depositAmountWei: 100n, timestamp: 1000 });

  assert.throws(() => updateChannelState(channel, 10n, 999), /precede channel creation/i);
  assert.throws(() => initiateChannelClose(channel, 999), /precede channel creation/i);

  const { channel: updated, update } = updateChannelState(channel, 10n, 1000);
  assert.throws(() => generateCloseProof(updated, { ...update, timestamp: 999 }, () => true),
    /state update timestamp/i);
  assert.throws(() => generateCloseProof(updated, { ...update, timestamp: NaN }, () => true),
    /state update timestamp/i);
});
