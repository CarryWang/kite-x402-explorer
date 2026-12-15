import test from 'node:test';
import assert from 'node:assert/strict';
import { PaymentStreamingSettlement } from '../src/lib/payment-streaming-settlement.js';

const terms = () => ({
  id: 'fixture-stream',
  sender: '0xSender',
  recipient: '0xRecipient',
  tokenAddress: '0xToken',
  depositAmount: 10n,
  durationSeconds: 10,
  now: 1000,
});

// 模拟JavaScript调用方违反同步boolean契约；不是新增异步验证器API。
const runtimeVerifier = (result: unknown) => (() => result) as () => boolean;
const nonBooleanResults: [string, unknown][] = [
  ['positive number', 1],
  ['text', 'approved'],
  ['object', { approved: false }],
  ['array', []],
  ['boxed false', new Boolean(false)],
  ['fulfilled false Promise', Promise.resolve(false)],
  ['fulfilled true Promise', Promise.resolve(true)],
];

test('nonboolean deposit approvals cannot create a funded stream', () => {
  const results = nonBooleanResults.map(([label, value]) => {
    let calls = 0;
    const engine = new PaymentStreamingSettlement(() => {
      calls++;
      return runtimeVerifier(value)();
    });
    let error: unknown;
    try { engine.createStream(terms()); } catch (caught) { error = caught; }
    return { label, rejected: error instanceof Error && /deposit verification/.test(error.message),
      stored: engine.getStream('fixture-stream') !== undefined, calls };
  });
  // 全部输入先执行再断言，原版不会在第一个反例失败时跳过后续返回类型。
  assert.deepEqual(results, nonBooleanResults.map(([label]) => ({ label, rejected: true, stored: false, calls: 1 })));
});

test('nonboolean claim approvals cannot consume vested balances', () => {
  const results = nonBooleanResults.map(([label, value]) => {
    let calls = 0;
    const engine = new PaymentStreamingSettlement(() => true, () => {
      calls++;
      return runtimeVerifier(value)();
    });
    engine.createStream(terms());
    let error: unknown;
    try { engine.claim('fixture-stream', 1n, 1010); } catch (caught) { error = caught; }
    return { label, rejected: error instanceof Error && /claim verification/.test(error.message),
      claimed: engine.getStream('fixture-stream')?.claimedAmount.toString(), calls };
  });
  assert.deepEqual(results, nonBooleanResults.map(([label]) => ({ label, rejected: true, claimed: '0', calls: 1 })));
});

test('literal true and false keep synchronous funding and claim behavior', () => {
  const refused = new PaymentStreamingSettlement(() => false);
  assert.throws(() => refused.createStream(terms()), /deposit verification/);
  assert.equal(refused.getStream('fixture-stream'), undefined);
  let approved = false;
  const engine = new PaymentStreamingSettlement(() => true, () => approved);
  const stream = engine.createStream(terms());
  assert.equal(stream.sender, '0xsender');
  assert.equal(stream.stopTime, 1010);
  assert.equal(engine.calculateAvailableBalance(stream.id, 1005), 5n);
  assert.throws(() => engine.claim(stream.id, 1n, 1010), /claim verification/);
  approved = true;
  assert.deepEqual(engine.claim(stream.id, 10n, 1010), { claimed: 10n, remainingBalance: 0n });
  assert.equal(engine.getStream(stream.id)?.isActive, false);
});

test('missing and falsey verifier results remain rejected without model mutations', () => {
  for (const value of [undefined, null, false, 0, NaN, '']) {
    const deposit = new PaymentStreamingSettlement(runtimeVerifier(value));
    assert.throws(() => deposit.createStream(terms()), /deposit verification/);
    assert.equal(deposit.getStream('fixture-stream'), undefined);
    const claim = new PaymentStreamingSettlement(() => true, runtimeVerifier(value));
    claim.createStream(terms());
    assert.throws(() => claim.claim('fixture-stream', 1n, 1010), /claim verification/);
    assert.equal(claim.getStream('fixture-stream')?.claimedAmount, 0n);
  }
  assert.throws(() => new PaymentStreamingSettlement().createStream(terms()), /deposit verification/);
  const noClaim = new PaymentStreamingSettlement(() => true);
  noClaim.createStream(terms());
  assert.throws(() => noClaim.claim('fixture-stream', 1n, 1010), /claim verification/);
});

test('verifier exceptions retain their identity and release the claim guard', () => {
  const failure = new Error('fixture verifier failed');
  const deposit = new PaymentStreamingSettlement(() => { throw failure; });
  assert.throws(() => deposit.createStream(terms()), (error) => error === failure);
  assert.equal(deposit.getStream('fixture-stream'), undefined);
  let fail = true;
  const claim = new PaymentStreamingSettlement(() => true, () => {
    if (fail) throw failure;
    return true;
  });
  claim.createStream(terms());
  assert.throws(() => claim.claim('fixture-stream', 1n, 1010), (error) => error === failure);
  assert.equal(claim.getStream('fixture-stream')?.claimedAmount, 0n);
  fail = false;
  assert.deepEqual(claim.claim('fixture-stream', 10n, 1010), { claimed: 10n, remainingBalance: 0n });
});

test('rejected nonboolean claims release their guard for a later literal approval', () => {
  let result: unknown = { approved: false };
  const engine = new PaymentStreamingSettlement(() => true, () => runtimeVerifier(result)());
  engine.createStream(terms());
  assert.throws(() => engine.claim('fixture-stream', 1n, 1010), /claim verification/);
  assert.equal(engine.getStream('fixture-stream')?.claimedAmount, 0n);
  result = true;
  assert.deepEqual(engine.claim('fixture-stream', 10n, 1010), { claimed: 10n, remainingBalance: 0n });
});

test('rejected nonboolean deposits leave their ID available for a real approval', () => {
  let result: unknown = Promise.resolve(false);
  const engine = new PaymentStreamingSettlement(() => runtimeVerifier(result)());
  assert.throws(() => engine.createStream(terms()), /deposit verification/);
  assert.equal(engine.getStream('fixture-stream'), undefined);
  result = true;
  assert.equal(engine.createStream(terms()).id, 'fixture-stream');
});

test('invalid verifier objects are rejected without coercion or thenable access', () => {
  let accesses = 0;
  const result = {
    get then() { accesses++; return () => true; },
    valueOf() { accesses++; return true; },
    [Symbol.toPrimitive]() { accesses++; return true; },
  };
  const deposit = new PaymentStreamingSettlement(runtimeVerifier(result));
  assert.throws(() => deposit.createStream(terms()), /deposit verification/);
  const claim = new PaymentStreamingSettlement(() => true, runtimeVerifier(result));
  claim.createStream(terms());
  assert.throws(() => claim.claim('fixture-stream', 1n, 1010), /claim verification/);
  assert.equal(accesses, 0);
});
