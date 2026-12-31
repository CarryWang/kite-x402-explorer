import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentSLAOracle } from '../src/lib/agent-sla-oracle.ts';

function setup() {
  const oracle = new AgentSLAOracle();
  oracle.registerSLASpec({
    provider: 'local-provider',
    serviceId: 'local-service',
    minUptimePercent: 99,
    maxP95LatencyMs: 100,
    maxErrorRatePercent: 1,
    stakedCollateralKite: 100,
    penaltyPerBreachKite: 10,
  });
  for (let i = 0; i < 10; i++) {
    oracle.recordHeartbeat({
      agentAddress: 'local-provider',
      serviceId: 'local-service',
      timestamp: 1,
      blockNumber: 1,
      latencyMs: 1,
      statusCode: 500,
      signature: 'local-fixture',
    });
  }
  const penalty = oracle.evaluateAndSlash('local-service')!;
  return { oracle, penalty };
}

test('refund vouchers reject blank or non-string recipients without consuming the pool', () => {
  const { oracle, penalty } = setup();
  for (const recipient of ['', '   ', null, 42]) {
    assert.throws(
      () => oracle.issueCallerRefund(recipient as string, 'local-service', penalty.penaltyId, 1),
      /recipient/i
    );
  }
  assert.throws(
    () => oracle.issueCallerRefund('alice', 'local-service', penalty.penaltyId, penalty.refundPoolAllocatedKite + 1),
    /refund/i
  );
  const fullPool = oracle.issueCallerRefund('alice', 'local-service', penalty.penaltyId, penalty.refundPoolAllocatedKite);
  assert.equal(fullPool.rebateAmountKite, penalty.refundPoolAllocatedKite);
});
