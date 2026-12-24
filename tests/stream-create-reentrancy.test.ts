import test from 'node:test';
import assert from 'node:assert/strict';
import { PaymentStreamingSettlement } from '../src/lib/payment-streaming-settlement.js';

const terms = (overrides: Partial<Parameters<PaymentStreamingSettlement['createStream']>[0]> = {}) => ({
  id: 'reentrant-stream',
  sender: '0xSender',
  recipient: '0xRecipient',
  tokenAddress: '0xToken',
  depositAmount: 100n,
  durationSeconds: 100,
  now: 1000,
  ...overrides,
});

test('reentrant stream creation from the deposit verifier cannot replace an in-flight stream', () => {
  let nestedError: unknown;
  let verifications = 0;
  let engine!: PaymentStreamingSettlement;
  engine = new PaymentStreamingSettlement((checked) => {
    verifications++;
    if (verifications === 1) {
      try {
        engine.createStream(terms({ depositAmount: 900n }));
      } catch (error) {
        nestedError = error;
      }
    }
    assert.equal(checked.depositAmount, 100n);
    return true;
  }, () => true);

  const created = engine.createStream(terms());

  assert.match((nestedError as Error).message, /already exists/);
  assert.equal(verifications, 1);
  assert.equal(created.depositAmount, 100n);
  assert.equal(engine.getStream('reentrant-stream')?.depositAmount, 100n);
  assert.deepEqual(engine.claim('reentrant-stream', 50n, 1050), {
    claimed: 50n,
    remainingBalance: 50n,
  });
});

test('a failed deposit verification releases its in-flight stream id for a later attempt', () => {
  let attempts = 0;
  const engine = new PaymentStreamingSettlement(() => {
    attempts++;
    return attempts > 1;
  });

  assert.throws(
    () => engine.createStream(terms()),
    /Stream deposit verification failed/,
  );
  assert.equal(engine.getStream('reentrant-stream'), undefined);

  const created = engine.createStream(terms({ depositAmount: 200n }));
  assert.equal(created.depositAmount, 200n);
  assert.equal(engine.getStream('reentrant-stream')?.depositAmount, 200n);
});
