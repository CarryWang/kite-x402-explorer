import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentSLAOracle, type AgentHeartbeat } from '../src/lib/agent-sla-oracle.js';

function ping(latencyMs: number): AgentHeartbeat {
  return {
    agentAddress: '0x1111111111111111111111111111111111111111',
    serviceId: 'svc',
    timestamp: 1,
    blockNumber: 1,
    latencyMs,
    statusCode: 200,
    signature: 'local-fixture',
  };
}

function setup(latencies: number[]): AgentSLAOracle {
  const oracle = new AgentSLAOracle();
  oracle.registerSLASpec({
    provider: 'provider',
    serviceId: 'svc',
    minUptimePercent: 99,
    maxP95LatencyMs: 500,
    maxErrorRatePercent: 1,
    stakedCollateralKite: 100,
    penaltyPerBreachKite: 10,
  });
  for (const latency of latencies) oracle.recordHeartbeat(ping(latency));
  return oracle;
}

test('large finite SLA latency samples keep the average finite', () => {
  const oracle = setup([1e308, 1e308]);
  const metrics = oracle.evaluateSLAMetrics('svc');
  assert.equal(Number.isFinite(metrics.avgLatencyMs), true);
  assert.equal(metrics.avgLatencyMs, 1e308);
});

test('mixed large and small SLA samples average without overflowing the sum', () => {
  const oracle = setup([1e308, 1e308, 0]);
  assert.equal(oracle.evaluateSLAMetrics('svc').avgLatencyMs, 2 * (1e308 / 3));
});

test('ordinary SLA latency averages keep rounding to the nearest millisecond', () => {
  assert.equal(setup([10, 11, 11]).evaluateSLAMetrics('svc').avgLatencyMs, 11);
  assert.equal(setup([1, 2]).evaluateSLAMetrics('svc').avgLatencyMs, 2);
});
