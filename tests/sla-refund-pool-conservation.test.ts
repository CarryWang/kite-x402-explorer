import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentSLAOracle } from '../src/lib/agent-sla-oracle.ts';

function setup() {
  const oracle = new AgentSLAOracle();
  oracle.registerSLASpec({ provider: 'local-provider', serviceId: 'local-service', minUptimePercent: 99, maxP95LatencyMs: 100,
    maxErrorRatePercent: 1, stakedCollateralKite: 100, penaltyPerBreachKite: 10 });
  for (let i = 0; i < 10; i++) oracle.recordHeartbeat({ agentAddress: 'local-provider', serviceId: 'local-service', timestamp: 1,
    blockNumber: 1, latencyMs: 1, statusCode: 500, signature: 'local-fixture' });
  const penalty = oracle.evaluateAndSlash('local-service')!;
  return { oracle, penalty };
}

test('refund vouchers require an existing penalty for the same service', () => {
  const { oracle, penalty } = setup();
  assert.throws(() => oracle.issueCallerRefund('alice', 'local-service', 'missing', 1));
  assert.throws(() => oracle.issueCallerRefund('alice', 'other-service', penalty.penaltyId, 1));
  assert.equal(oracle.getVouchersForCaller('alice').length, 0);
});

test('issued and redeemed vouchers together cannot overdraw the penalty pool', () => {
  const { oracle, penalty } = setup();
  const first = oracle.issueCallerRefund('alice', 'local-service', penalty.penaltyId, 5);
  oracle.redeemVoucher(first.voucherId);
  assert.throws(() => oracle.issueCallerRefund('bob', 'local-service', penalty.penaltyId, 4));
  const second = oracle.issueCallerRefund('bob', 'local-service', penalty.penaltyId, 3);
  assert.equal(second.rebateAmountKite, 3);
  assert.throws(() => oracle.issueCallerRefund('eve', 'local-service', penalty.penaltyId, 1));
});

test('nonpositive and nonfinite refunds never allocate a voucher', () => {
  const { oracle, penalty } = setup();
  for (const value of [0, -1, NaN, Infinity, -Infinity])
    assert.throws(() => oracle.issueCallerRefund('alice', 'local-service', penalty.penaltyId, value));
  assert.equal(oracle.getVouchersForCaller('alice').length, 0);
});
