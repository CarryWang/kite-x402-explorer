import assert from 'node:assert/strict';
import test from 'node:test';
import { ProtocolPerformanceTracker, type SettlementLatencyMetric } from '../src/lib/performance-tracker.js';

function metric(latencyMs: number, serviceName = 'local'): SettlementLatencyMetric {
  return {
    serviceName,
    endpointPath: '/v1/task',
    step1ProbeMs: latencyMs,
    step2SigningMs: latencyMs,
    step3SettlementMs: latencyMs,
    totalRoundtripMs: latencyMs,
    timestamp: 1000,
    success: true,
  };
}

test('large finite latency samples keep summary averages finite', () => {
  const tracker = new ProtocolPerformanceTracker();
  tracker.recordMetric(metric(1e308));
  tracker.recordMetric(metric(1e308));

  const summary = tracker.getSummary();
  assert.ok(summary);
  for (const average of [summary.avgProbeMs, summary.avgSigningMs, summary.avgSettlementMs, summary.avgTotalMs]) {
    assert.equal(average, 1e308);
  }
});

test('mixed large and small samples average without overflowing the sum', () => {
  const tracker = new ProtocolPerformanceTracker();
  tracker.recordMetric(metric(1e308));
  tracker.recordMetric(metric(1e308));
  tracker.recordMetric(metric(0));

  assert.equal(tracker.getSummary()?.avgTotalMs, 2 * (1e308 / 3));
  assert.equal(tracker.getSummary('local')?.avgProbeMs, 2 * (1e308 / 3));
});

test('ordinary summary averages keep rounding to the nearest millisecond', () => {
  const tracker = new ProtocolPerformanceTracker();
  for (const value of [10, 11, 11]) tracker.recordMetric(metric(value));
  assert.equal(tracker.getSummary()?.avgProbeMs, 11);

  const halves = new ProtocolPerformanceTracker();
  halves.recordMetric(metric(1));
  halves.recordMetric(metric(2));
  assert.equal(halves.getSummary()?.avgTotalMs, 2);
});
