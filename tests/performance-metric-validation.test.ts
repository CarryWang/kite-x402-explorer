import assert from 'node:assert/strict';
import test from 'node:test';
import { ProtocolPerformanceTracker, type SettlementLatencyMetric } from '../src/lib/performance-tracker.js';

function metric(): SettlementLatencyMetric {
  return {
    serviceName: 'local',
    endpointPath: '/v1/task',
    step1ProbeMs: 10,
    step2SigningMs: 20,
    step3SettlementMs: 30,
    totalRoundtripMs: 60,
    timestamp: 1000,
    success: true,
  };
}

test('recording rejects non-finite or negative latency samples without altering history', () => {
  const tracker = new ProtocolPerformanceTracker(2);
  tracker.recordMetric(metric());

  const invalidSamples: Partial<SettlementLatencyMetric>[] = [
    { step1ProbeMs: NaN },
    { step2SigningMs: Infinity },
    { step3SettlementMs: -1 },
    { totalRoundtripMs: NaN },
  ];
  for (const sample of invalidSamples) {
    assert.throws(
      () => tracker.recordMetric({ ...metric(), ...sample }),
      { message: 'Performance latencies must be finite non-negative numbers' },
    );
  }

  assert.equal(tracker.getAllMetrics().length, 1);
  assert.equal(tracker.getSummary()?.avgProbeMs, 10);
});

test('recording rejects invalid timestamps without altering history', () => {
  const tracker = new ProtocolPerformanceTracker();
  tracker.recordMetric(metric());

  for (const timestamp of [NaN, Infinity, -1]) {
    assert.throws(
      () => tracker.recordMetric({ ...metric(), timestamp }),
      { message: 'Performance timestamp must be a finite non-negative number' },
    );
  }

  assert.equal(tracker.getAllMetrics().length, 1);
  assert.equal(tracker.getAllMetrics()[0].timestamp, 1000);
});

test('zero-valued latencies and timestamps remain valid samples', () => {
  const tracker = new ProtocolPerformanceTracker();
  tracker.recordMetric({
    ...metric(),
    step1ProbeMs: 0,
    step2SigningMs: 0,
    step3SettlementMs: 0,
    totalRoundtripMs: 0,
    timestamp: 0,
  });

  assert.equal(tracker.getSummary()?.sampleCount, 1);
  assert.equal(tracker.getSummary()?.avgTotalMs, 0);
});
