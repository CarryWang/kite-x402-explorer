import assert from 'node:assert/strict';
import test from 'node:test';
import { ProtocolPerformanceTracker, type SettlementLatencyMetric } from '../src/lib/performance-tracker.js';

function hugeMetric(): SettlementLatencyMetric {
  return {
    serviceName: 'local',
    endpointPath: '/v1/task',
    step1ProbeMs: Number.MAX_VALUE,
    step2SigningMs: Number.MAX_VALUE,
    step3SettlementMs: Number.MAX_VALUE,
    totalRoundtripMs: Number.MAX_VALUE,
    timestamp: 1000,
    success: true,
  };
}

test('average latency summaries stay finite when finite samples overflow the sum', () => {
  const tracker = new ProtocolPerformanceTracker();
  tracker.recordMetric(hugeMetric());
  tracker.recordMetric({ ...hugeMetric(), success: false });

  const summary = tracker.getSummary();
  assert.ok(summary);
  assert.equal(summary.avgProbeMs, Number.MAX_VALUE);
  assert.equal(summary.avgSigningMs, Number.MAX_VALUE);
  assert.equal(summary.avgSettlementMs, Number.MAX_VALUE);
  assert.equal(summary.avgTotalMs, Number.MAX_VALUE);
  assert.equal(summary.successRate, 50);
});

test('overflowing averages keep the midpoint of extreme and zero latencies', () => {
  const tracker = new ProtocolPerformanceTracker();
  tracker.recordMetric(hugeMetric());
  tracker.recordMetric({
    ...hugeMetric(),
    step1ProbeMs: 0,
    step2SigningMs: 0,
    step3SettlementMs: 0,
    totalRoundtripMs: 0,
  });

  const summary = tracker.getSummary();
  assert.ok(summary);
  assert.equal(summary.avgProbeMs, Number.MAX_VALUE / 2);
  assert.equal(summary.avgSigningMs, Number.MAX_VALUE / 2);
  assert.equal(summary.avgSettlementMs, Number.MAX_VALUE / 2);
  assert.equal(summary.avgTotalMs, Number.MAX_VALUE / 2);
});
