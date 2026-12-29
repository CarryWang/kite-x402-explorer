import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentSLAOracle, type AgentHeartbeat } from '../src/lib/agent-sla-oracle.js';

function ping(latencyMs: number, statusCode = 200): AgentHeartbeat {
  return {
    agentAddress: '0x1111111111111111111111111111111111111111',
    serviceId: 'svc',
    timestamp: 1,
    blockNumber: 1,
    latencyMs,
    statusCode,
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

test('a single outlier in 20 samples is not reported as the p95 latency', () => {
  // 19 fast samples put the 95th-percentile nearest rank at the 19th value.
  const oracle = setup([...Array(19).fill(100), 1000]);
  const metrics = oracle.evaluateSLAMetrics('svc');

  assert.equal(metrics.p95LatencyMs, 100);
  assert.equal(metrics.isCompliant, true);
  assert.equal(oracle.evaluateAndSlash('svc'), null);
});

test('two slow samples in 20 still breach the p95 SLA and trigger a latency penalty', () => {
  const oracle = setup([...Array(18).fill(100), 1000, 1000]);
  const metrics = oracle.evaluateSLAMetrics('svc');

  assert.equal(metrics.p95LatencyMs, 1000);
  assert.equal(metrics.isCompliant, false);
  assert.equal(oracle.evaluateAndSlash('svc')?.violationReason, 'LATENCY_EXCEEDED');
});

test('windows smaller than 20 keep reporting the slowest sample as p95', () => {
  const oracle = setup([...Array(9).fill(100), 800]);
  assert.equal(oracle.evaluateSLAMetrics('svc').p95LatencyMs, 800);
});
