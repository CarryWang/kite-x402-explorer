import assert from 'node:assert/strict';
import test from 'node:test';
import { PaymentStreamingSettlement } from '../src/lib/payment-streaming-settlement.js';

const validTerms = () => ({
  id: 'stream-inputs',
  sender: '0xSender',
  recipient: '0xRecipient',
  tokenAddress: '0xToken',
  depositAmount: 100n,
  durationSeconds: 100,
  now: 1000,
});

test('stream creation rejects malformed identifiers and parties before deposit verification', () => {
  const invalidFields: Array<[string, Record<string, unknown>, RegExp]> = [
    ['id', { id: '   ' }, /Stream id/],
    ['id type', { id: 42 }, /Stream id/],
    ['sender', { sender: '' }, /sender, recipient, and token address/],
    ['recipient type', { recipient: null }, /sender, recipient, and token address/],
    ['token', { tokenAddress: '   ' }, /sender, recipient, and token address/],
  ];

  for (const [label, overrides, expected] of invalidFields) {
    let verifications = 0;
    const engine = new PaymentStreamingSettlement(() => {
      verifications++;
      return true;
    });
    assert.throws(
      () => engine.createStream({ ...validTerms(), ...overrides } as unknown as Parameters<PaymentStreamingSettlement['createStream']>[0]),
      expected,
      label,
    );
    assert.equal(verifications, 0, label);
    assert.equal(engine.getStream('stream-inputs'), undefined, label);
  }
});

test('stream creation rejects non-bigint deposits without invoking verification', () => {
  for (const depositAmount of [100, '100', null, undefined, Number.NaN]) {
    let verifications = 0;
    const engine = new PaymentStreamingSettlement(() => {
      verifications++;
      return true;
    });
    assert.throws(
      () => engine.createStream({ ...validTerms(), depositAmount } as unknown as Parameters<PaymentStreamingSettlement['createStream']>[0]),
      /Deposit amount must be a positive bigint/,
      String(depositAmount),
    );
    assert.equal(verifications, 0, String(depositAmount));
    assert.equal(engine.getStream('stream-inputs'), undefined, String(depositAmount));
  }
});

test('claims reject non-bigint amounts before claim verification or balance changes', () => {
  for (const amount of [10, '10', null, undefined, { toString: () => '10' }]) {
    let verifications = 0;
    const engine = new PaymentStreamingSettlement(() => true, () => {
      verifications++;
      return true;
    });
    engine.createStream(validTerms());
    assert.throws(
      () => engine.claim('stream-inputs', amount as unknown as bigint, 1050),
      /Claim amount must be a positive bigint/,
      String(amount),
    );
    assert.equal(verifications, 0, String(amount));
    assert.equal(engine.getStream('stream-inputs')?.claimedAmount, 0n, String(amount));
  }
});

test('valid stream creation and claims continue to work', () => {
  const engine = new PaymentStreamingSettlement(() => true, () => true);
  const stream = engine.createStream(validTerms());
  assert.equal(stream.id, 'stream-inputs');
  assert.deepEqual(engine.claim('stream-inputs', 25n, 1050), {
    claimed: 25n,
    remainingBalance: 75n,
  });
});
