import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPaymasterPool,
  depositGasToPool,
  executeSponsoredRelay,
  type RelayRequest,
} from '../src/lib/gasless-paymaster-relay.js';

const SPONSOR = '0x1111111111111111111111111111111111111111';
const AGENT = '0x2222222222222222222222222222222222222222';
const TOKEN = '0x3333333333333333333333333333333333333333';

function poolParams() {
  return {
    poolId: 'local',
    sponsor: SPONSOR,
    initialDepositWei: 100n,
    policy: { maxGasLimitPerTx: 100n, allowedTokens: [TOKEN], dailyAgentGasCapWei: 1000n },
  };
}

const relayRequest = (): RelayRequest => ({
  agent: AGENT,
  token: TOKEN,
  amount: 1n,
  estimatedGas: 10n,
  nonce: 'original',
  signature: 'local-unverified',
});

// 模拟 JavaScript 调用方违反同步 boolean 契约；不是新增异步验证器 API。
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

test('nonboolean funding approvals cannot create a paymaster pool', () => {
  const results = nonBooleanResults.map(([label, value]) => {
    let calls = 0;
    let error: unknown;
    try {
      createPaymasterPool(poolParams(), () => {
        calls++;
        return runtimeVerifier(value)();
      });
    } catch (caught) {
      error = caught;
    }
    return {
      label,
      rejected: error instanceof Error && /funding/.test(error.message),
      calls,
    };
  });
  assert.deepEqual(results, nonBooleanResults.map(([label]) => ({ label, rejected: true, calls: 1 })));
});

test('nonboolean deposit approvals cannot credit a pool balance', () => {
  const results = nonBooleanResults.map(([label, value]) => {
    const before = createPaymasterPool(poolParams(), () => true);
    let calls = 0;
    let error: unknown;
    try {
      depositGasToPool(before, 10n, () => {
        calls++;
        return runtimeVerifier(value)();
      });
    } catch (caught) {
      error = caught;
    }
    return {
      label,
      rejected: error instanceof Error && /deposit/.test(error.message),
      balance: before.balanceWei.toString(),
      calls,
    };
  });
  assert.deepEqual(
    results,
    nonBooleanResults.map(([label]) => ({ label, rejected: true, balance: '100', calls: 1 }))
  );
});

test('nonboolean relay approvals cannot spend pool funds or consume the nonce', () => {
  const results = nonBooleanResults.map(([label, value]) => {
    const before = createPaymasterPool(poolParams(), () => true);
    const request = relayRequest();
    let calls = 0;
    let error: unknown;
    try {
      executeSponsoredRelay(before, request, 1n, () => {
        calls++;
        return runtimeVerifier(value)();
      });
    } catch (caught) {
      error = caught;
    }
    return {
      label,
      rejected: error instanceof Error && /relay request/.test(error.message),
      balance: before.balanceWei.toString(),
      spent: before.spentWei.toString(),
      nonces: before.consumedNonces.size,
      daily: before.agentDailySpend.size,
      calls,
    };
  });
  assert.deepEqual(
    results,
    nonBooleanResults.map(([label]) => ({
      label,
      rejected: true,
      balance: '100',
      spent: '0',
      nonces: 0,
      daily: 0,
      calls: 1,
    }))
  );
});

test('literal true approvals keep synchronous funding, deposit and relay behavior', () => {
  const created = createPaymasterPool(poolParams(), () => true);
  assert.equal(created.balanceWei, 100n);

  const deposited = depositGasToPool(created, 10n, () => true);
  assert.equal(deposited.balanceWei, 110n);
  assert.equal(created.balanceWei, 100n);

  const { receipt, updatedPool } = executeSponsoredRelay(created, relayRequest(), 1n, () => true);
  assert.equal(receipt.totalCostWei, 10n);
  assert.equal(updatedPool.balanceWei, 90n);
  assert.equal(created.balanceWei, 100n);
  assert.equal(updatedPool.consumedNonces.has(`${AGENT}:original`), true);
});

test('false, missing and throwing verifiers leave paymaster state unchanged', () => {
  assert.throws(() => createPaymasterPool(poolParams(), () => false), /funding/);
  assert.throws(() => createPaymasterPool(poolParams()), /funding/);

  const before = createPaymasterPool(poolParams(), () => true);
  assert.throws(() => depositGasToPool(before, 10n, () => false), /deposit/);
  assert.throws(() => depositGasToPool(before, 10n), /deposit/);
  assert.throws(() => executeSponsoredRelay(before, relayRequest(), 1n, () => false), /relay request/);
  assert.throws(() => executeSponsoredRelay(before, relayRequest(), 1n), /relay request/);

  const failure = new Error('fixture verifier failed');
  assert.throws(() => depositGasToPool(before, 10n, () => { throw failure; }), (error) => error === failure);
  assert.throws(() => executeSponsoredRelay(before, relayRequest(), 1n, () => { throw failure; }), (error) => error === failure);
  assert.equal(before.balanceWei, 100n);
  assert.equal(before.spentWei, 0n);
  assert.equal(before.consumedNonces.size, 0);
  assert.equal(before.agentDailySpend.size, 0);

  // 被拒绝的请求可在真实批准后重试，nonce 尚未被占用。
  const approved = executeSponsoredRelay(before, relayRequest(), 1n, () => true);
  assert.equal(approved.updatedPool.balanceWei, 90n);
});
