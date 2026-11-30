import test from 'node:test';
import assert from 'node:assert/strict';
import { AnomalySpikeDetector } from '../src/lib/anomaly-spike-detector.js';
test('retained observations do not alias a caller-reused sample', () => {
  const detector = new AnomalySpikeDetector();
  const first = { timestamp: 1, volumeUsd: 100, failureRate: 0 };
  detector.recordObservation(first);
  for (let i = 2; i <= 5; i++)
    detector.recordObservation({
      timestamp: i,
      volumeUsd: 100,
      failureRate: 0,
    });
  first.volumeUsd = 10000;
  const alert = detector.recordObservation({
    timestamp: 6,
    volumeUsd: 1000,
    failureRate: 0,
  });
  assert.equal(alert.movingAverageUsd, 100);
  assert.equal(alert.isAnomaly, true);
});
test('invalid history and threshold settings cannot disable bounded detection', () => {
  for (const window of [0, -1, NaN, Infinity, 1.5])
    assert.throws(() => new AnomalySpikeDetector(window));
  for (const threshold of [NaN, Infinity, -1])
    assert.throws(() => new AnomalySpikeDetector(20, threshold));
  assert.doesNotThrow(() => new AnomalySpikeDetector(1, 0));
});
