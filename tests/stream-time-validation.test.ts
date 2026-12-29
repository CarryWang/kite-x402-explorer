import test from 'node:test';
import assert from 'node:assert/strict';
import { PaymentStreamingSettlement } from '../src/lib/payment-streaming-settlement.js';

const terms = () => ({
  id: 'time-bounds',
  sender: '0xSender',
  recipient: '0xRecipient',
  tokenAddress: '0xToken',
  depositAmount: 1000n,
  durationSeconds: 100,
  now: 1000,
});

test('stream creation rejects negative start clocks instead of vesting before epoch', () => {
  const engine = new PaymentStreamingSettlement(() => true, () => true);
  assert.throws(
    () => engine.createStream({ ...terms(), now: -5 }),
    /Stream time must be valid/,
  );
  assert.equal(engine.getStream('time-bounds'), undefined);
});

test('stream creation rejects end times outside the safe integer range', () => {
  const engine = new PaymentStreamingSettlement(() => true, () => true);
  let verifierCalls = 0;
  const guarded = new PaymentStreamingSettlement(() => { verifierCalls++; return true; }, () => true);
  assert.throws(
    () => guarded.createStream({ ...terms(), durationSeconds: Number.MAX_SAFE_INTEGER }),
    /exceeds the supported range/,
  );
  assert.equal(guarded.getStream('time-bounds'), undefined);
  assert.equal(verifierCalls, 0);
  assert.throws(
    () => engine.createStream({ ...terms(), durationSeconds: Number.MAX_SAFE_INTEGER }),
    /exceeds the supported range/,
  );
});

test('claims reject non-safe or negative clocks while keeping the future boundary', () => {
  const engine = new PaymentStreamingSettlement(() => true, () => true);
  engine.createStream(terms());
  for (const invalid of [Number.NaN, Infinity, -1, 1000.5]) {
    assert.throws(() => engine.calculateAvailableBalance('time-bounds', invalid), /nonnegative safe integer/);
  }
  const future = Math.floor(Date.now() / 1000) + 3600;
  assert.throws(() => engine.calculateAvailableBalance('time-bounds', future), /future/);
  assert.equal(engine.calculateAvailableBalance('time-bounds', 1050), 500n);
  assert.equal(engine.calculateAvailableBalance('time-bounds', 1100), 1000n);
});
