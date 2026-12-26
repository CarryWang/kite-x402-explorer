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

test('triggers a capacity_reached checkpoint when remaining capacity after an earlier checkpoint is below threshold', () => {
  const opened = openStreamChannel('tail-capacity', payer, recipient, 100n);
  const first = allocateStreamTicket(opened, 60n);
  assert.equal(shouldTriggerCheckpoint(first.channel), true);

  const firstCheckpoint = closeOrSettleChannel(first.channel);
  assert.equal(firstCheckpoint.channel.settledCumulativeWei, 60n);
  assert.equal(shouldTriggerCheckpoint(firstCheckpoint.channel), false);

  const tail = allocateStreamTicket(firstCheckpoint.channel, 40n);
  assert.equal(tail.channel.totalCumulativeWei, 100n);
  assert.equal(shouldTriggerCheckpoint(tail.channel), true);

  const finalCheckpoint = closeOrSettleChannel(tail.channel);
  assert.equal(finalCheckpoint.settlement.settlementTriggerReason, 'capacity_reached');
  assert.equal(finalCheckpoint.settlement.totalSettledWei, 100n);
  assert.equal(shouldTriggerCheckpoint(finalCheckpoint.channel), false);
  assert.throws(() => closeOrSettleChannel(finalCheckpoint.channel), /checkpoint settlement criteria/i);
});

test('rejects non-terminal checkpoints before criteria are met while still allowing terminal full close', () => {
  const opened = openStreamChannel('premature', payer, recipient, 100n);
  assert.throws(() => closeOrSettleChannel(opened), /checkpoint settlement criteria/i);

  const partial = allocateStreamTicket(opened, 20n);
  assert.equal(shouldTriggerCheckpoint(partial.channel), false);
  assert.throws(() => closeOrSettleChannel(partial.channel), /checkpoint settlement criteria/i);

  const closed = closeOrSettleChannel(partial.channel, true);
  assert.equal(closed.settlement.settlementTriggerReason, 'channel_close');
  assert.equal(closed.settlement.totalSettledWei, 20n);
  assert.equal(closed.channel.isOpen, false);
});

test('rejects inconsistent channel accounting state', () => {
  const opened = openStreamChannel('corrupt', payer, recipient, 100n);
  const tampered = { ...opened, totalCumulativeWei: 30n, settledCumulativeWei: 40n };
  assert.equal(shouldTriggerCheckpoint(tampered), false);
  assert.throws(() => closeOrSettleChannel(tampered), /accounting state/i);
  assert.throws(() => closeOrSettleChannel(tampered, true), /accounting state/i);
});
