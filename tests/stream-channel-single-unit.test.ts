import test from 'node:test';
import assert from 'node:assert/strict';
import {
  openStreamChannel,
  allocateStreamTicket,
  shouldTriggerCheckpoint,
} from '../src/lib/stream-channel-router.js';

const payer = '0x1111111111111111111111111111111111111111' as const;
const recipient = '0x2222222222222222222222222222222222222222' as const;

test('a one-unit channel keeps a positive default threshold and can trigger settlement', () => {
  const opened = openStreamChannel('single-unit', payer, recipient, 1n);
  assert.equal(opened.settlementThresholdWei, 1n);

  const allocated = allocateStreamTicket(opened, 1n);
  assert.equal(allocated.channel.totalCumulativeWei, 1n);
  assert.equal(shouldTriggerCheckpoint(allocated.channel), true);

  assert.throws(() => openStreamChannel('invalid', payer, recipient, 1n, 0n), /threshold/i);
  assert.throws(() => openStreamChannel('invalid', payer, recipient, 0n), /capacity/i);
});
