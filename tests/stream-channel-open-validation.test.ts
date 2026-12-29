import test from 'node:test';
import assert from 'node:assert/strict';
import { openStreamChannel } from '../src/lib/stream-channel-router.js';

const payer = '0x1111111111111111111111111111111111111111' as const;
const recipient = '0x2222222222222222222222222222222222222222' as const;
const ZERO = '0x0000000000000000000000000000000000000000' as const;

test('opening a streaming channel rejects missing, malformed or zero party addresses', () => {
  for (const [payerAddress, recipientAddress] of [
    ['', recipient],
    ['payer', recipient],
    ['0x1234', recipient],
    ['0x' + 'g'.repeat(40), recipient],
    [payer, ''],
    [payer, 'payee'],
    [payer, '0x' + '2'.repeat(39)],
    [payer, '0x' + '2'.repeat(41)],
    [ZERO, recipient],
    [ZERO.toUpperCase() as `0x${string}`, recipient],
    [payer, ZERO],
  ] as const) {
    assert.throws(
      () => openStreamChannel('chan_1', payerAddress as `0x${string}`, recipientAddress as `0x${string}`, 100n),
      /payer and recipient/i,
      `${payerAddress} -> ${recipientAddress}`,
    );
  }
});

test('opening a streaming channel rejects a payer that is the same address as the recipient', () => {
  assert.throws(() => openStreamChannel('chan_1', payer, payer, 100n), /different addresses/i);
  assert.throws(
    () => openStreamChannel('chan_1', payer, payer.toUpperCase().replace('0X', '0x') as `0x${string}`, 100n),
    /different addresses/i,
  );
});

test('opening a streaming channel rejects an empty channel ID', () => {
  for (const channelId of ['', '   ']) {
    assert.throws(() => openStreamChannel(channelId, payer, recipient, 100n), /Channel ID/i, JSON.stringify(channelId));
  }
});

test('valid mixed-case party addresses still open a channel', () => {
  const mixedPayer = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01' as `0x${string}`;
  const opened = openStreamChannel('chan_1', mixedPayer, recipient, 100n);
  assert.equal(opened.payer, mixedPayer);
  assert.equal(opened.recipient, recipient);
  assert.equal(opened.maxChannelCapacityWei, 100n);
});
