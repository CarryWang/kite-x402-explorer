import assert from 'node:assert/strict';
import test from 'node:test';
import { allocateStreamTicket, openStreamChannel } from '../src/lib/stream-channel-router.js';

const payer = '0x1111111111111111111111111111111111111111' as const;
const recipient = '0x2222222222222222222222222222222222222222' as const;

test('openStreamChannel rejects empty channel IDs and invalid party addresses', () => {
  for (const channelId of ['', '   ', null, undefined]) {
    assert.throws(
      () => openStreamChannel(channelId as unknown as string, payer, recipient, 100n),
      /Channel ID must be a non-empty string/,
      String(channelId),
    );
  }

  for (const invalid of [
    '',
    'payer',
    '0x1234',
    '0x' + 'g'.repeat(40),
    '0x' + '0'.repeat(40),
    null,
    undefined,
  ]) {
    assert.throws(
      () => openStreamChannel('channel', invalid as unknown as `0x${string}`, recipient, 100n),
      /valid nonzero EVM addresses/,
      `payer ${String(invalid)}`,
    );
    assert.throws(
      () => openStreamChannel('channel', payer, invalid as unknown as `0x${string}`, 100n),
      /valid nonzero EVM addresses/,
      `recipient ${String(invalid)}`,
    );
  }

  assert.throws(
    () => openStreamChannel('channel', payer, payer, 100n),
    /different addresses/,
  );
  const mixed = `0x${'aB'.repeat(20)}` as const;
  assert.throws(
    () => openStreamChannel('channel', mixed, mixed.toLowerCase() as `0x${string}`, 100n),
    /different addresses/,
  );
});

test('openStreamChannel accepts mixed-case distinct party addresses', () => {
  const mixedPayer = `0x${'aB'.repeat(20)}` as const;
  const mixedRecipient = `0x${'Cd'.repeat(20)}` as const;
  const channel = openStreamChannel('channel', mixedPayer, mixedRecipient, 100n);
  const { channel: updated, ticket } = allocateStreamTicket(channel, 10n);
  assert.equal(ticket.channelId, 'channel');
  assert.equal(ticket.payer, mixedPayer);
  assert.equal(ticket.recipient, mixedRecipient);
  assert.equal(updated.totalCumulativeWei, 10n);
});
