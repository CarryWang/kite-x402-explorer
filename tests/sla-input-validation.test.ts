import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentSLAOracle, type AgentHeartbeat, type SLASpec } from '../src/lib/agent-sla-oracle.js';

function validSpec(overrides: Partial<SLASpec> = {}): SLASpec {
  return {
    provider: 'provider',
    serviceId: 'svc',
    minUptimePercent: 99,
    maxP95LatencyMs: 500,
    maxErrorRatePercent: 1,
    stakedCollateralKite: 100,
    penaltyPerBreachKite: 10,
    ...overrides,
  };
}

function heartbeat(overrides: Partial<AgentHeartbeat> = {}): AgentHeartbeat {
  return {
    agentAddress: '0x1111111111111111111111111111111111111111',
    serviceId: 'svc',
    timestamp: 1,
    blockNumber: 1,
    latencyMs: 100,
    statusCode: 200,
    signature: 'local-fixture',
    ...overrides,
  };
}

test('registerSLASpec rejects invalid thresholds and penalties without changing the stored spec', () => {
  const oracle = new AgentSLAOracle();
  oracle.registerSLASpec(validSpec());

  const invalidSpecs: Array<[string, unknown]> = [
    ['empty provider', validSpec({ provider: '  ' })],
    ['empty service id', validSpec({ serviceId: '' })],
    ['NaN uptime threshold', validSpec({ minUptimePercent: Number.NaN })],
    ['uptime below zero', validSpec({ minUptimePercent: -1 })],
    ['uptime above 100', validSpec({ minUptimePercent: 100.1 })],
    ['negative latency limit', validSpec({ maxP95LatencyMs: -1 })],
    ['infinite latency limit', validSpec({ maxP95LatencyMs: Infinity })],
    ['NaN error threshold', validSpec({ maxErrorRatePercent: Number.NaN })],
    ['error threshold above 100', validSpec({ maxErrorRatePercent: 101 })],
    ['negative collateral', validSpec({ stakedCollateralKite: -1 })],
    ['infinite collateral', validSpec({ stakedCollateralKite: Infinity })],
    ['negative penalty', validSpec({ penaltyPerBreachKite: -1 })],
    ['NaN penalty', validSpec({ penaltyPerBreachKite: Number.NaN })],
    ['null spec', null],
  ];
  for (const [label, spec] of invalidSpecs) {
    assert.throws(() => oracle.registerSLASpec(spec as SLASpec), `${label} should be rejected`);
  }

  // The originally registered collateral and penalty still apply after rejected updates.
  for (let i = 0; i < 10; i++) oracle.recordHeartbeat(heartbeat({ statusCode: 500 }));
  const penalty = oracle.evaluateAndSlash('svc');
  assert.equal(penalty?.slashedAmountKite, 10);
  assert.equal(penalty?.remainingCollateralKite, 90);
});

test('recordHeartbeat rejects malformed samples before they fill the latency window', () => {
  const oracle = new AgentSLAOracle();
  oracle.registerSLASpec(validSpec());

  const invalidPings: Array<[string, unknown]> = [
    ['NaN latency', heartbeat({ latencyMs: Number.NaN })],
    ['infinite latency', heartbeat({ latencyMs: Infinity })],
    ['negative latency', heartbeat({ latencyMs: -1 })],
    ['NaN status code', heartbeat({ statusCode: Number.NaN })],
    ['fractional status code', heartbeat({ statusCode: 200.5 })],
    ['status code below HTTP range', heartbeat({ statusCode: 99 })],
    ['status code above HTTP range', heartbeat({ statusCode: 600 })],
    ['negative timestamp', heartbeat({ timestamp: -1 })],
    ['fractional timestamp', heartbeat({ timestamp: 1.5 })],
    ['unsafe timestamp', heartbeat({ timestamp: Number.MAX_SAFE_INTEGER + 1 })],
    ['negative block number', heartbeat({ blockNumber: -1 })],
    ['empty service id', heartbeat({ serviceId: ' ' })],
    ['null ping', null],
  ];
  for (const [label, ping] of invalidPings) {
    assert.throws(() => oracle.recordHeartbeat(ping as AgentHeartbeat), `${label} should be rejected`);
  }

  const empty = oracle.evaluateSLAMetrics('svc');
  assert.equal(empty.totalPings, 0);
  assert.equal(empty.avgLatencyMs, 0);
  assert.equal(empty.p95LatencyMs, 0);
});

test('rejected heartbeats cannot hide an SLA breach from compliance checks', () => {
  const oracle = new AgentSLAOracle();
  oracle.registerSLASpec(validSpec());
  for (let i = 0; i < 10; i++) oracle.recordHeartbeat(heartbeat({ latencyMs: 1000, statusCode: 200 }));
  assert.equal(oracle.evaluateSLAMetrics('svc').isCompliant, false);

  assert.throws(() => oracle.recordHeartbeat(heartbeat({ latencyMs: Number.NaN })));
  assert.throws(() => oracle.recordHeartbeat(heartbeat({ latencyMs: 100, statusCode: Number.NaN })));
  const metrics = oracle.evaluateSLAMetrics('svc');
  assert.equal(metrics.totalPings, 10);
  assert.equal(metrics.p95LatencyMs, 1000);
  assert.equal(metrics.isCompliant, false);
  assert.equal(oracle.evaluateAndSlash('svc')?.violationReason, 'LATENCY_EXCEEDED');
});
