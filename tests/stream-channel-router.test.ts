import test from 'node:test';
import assert from 'node:assert/strict';
import {
  openStreamChannel,
  allocateStreamTicket,
  shouldTriggerCheckpoint,
  closeOrSettleChannel,
} from '../src/lib/stream-channel-router.js';

const payer = '0x1111111111111111111111111111111111111111' as const;
const recipient = '0x2222222222222222222222222222222222222222' as const;

test('a checkpoint keeps lifetime cumulative tickets monotonic and enforces channel capacity', () => {
  const opened = openStreamChannel('local', payer, recipient, 100n);
  assert.equal(shouldTriggerCheckpoint(opened), false);

  const first = allocateStreamTicket(opened, 50n);
  assert.equal(first.ticket.cumulativeWei, 50n);
  assert.equal(shouldTriggerCheckpoint(first.channel), true);

  const checkpoint = closeOrSettleChannel(first.channel);
  assert.equal(checkpoint.settlement.totalSettledWei, 50n);
  assert.equal(checkpoint.channel.isOpen, true);
  assert.equal(checkpoint.channel.totalCumulativeWei, 50n);
  assert.equal(checkpoint.channel.settledCumulativeWei, 50n);
  assert.equal(shouldTriggerCheckpoint(checkpoint.channel), false);

  const second = allocateStreamTicket(checkpoint.channel, 10n);
  assert.equal(second.ticket.sequenceNonce, 2);
  assert.equal(second.ticket.cumulativeWei, 60n);
  assert.equal(second.channel.totalCumulativeWei, 60n);
  assert.equal(shouldTriggerCheckpoint(second.channel), false);

  const final = allocateStreamTicket(second.channel, 40n);
  assert.equal(final.ticket.cumulativeWei, 100n);
  assert.equal(shouldTriggerCheckpoint(final.channel), true);
  assert.throws(() => allocateStreamTicket(final.channel, 1n), /capacity exceeded/i);

  const capacityCheckpoint = closeOrSettleChannel(final.channel);
  assert.equal(capacityCheckpoint.settlement.settlementTriggerReason, 'capacity_reached');
  assert.equal(capacityCheckpoint.settlement.totalSettledWei, 100n);
  assert.equal(capacityCheckpoint.channel.isOpen, true);
  assert.equal(shouldTriggerCheckpoint(capacityCheckpoint.channel), false);
  assert.throws(() => allocateStreamTicket(capacityCheckpoint.channel, 1n), /capacity exceeded/i);
});
