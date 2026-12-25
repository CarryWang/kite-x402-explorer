import test from 'node:test';
import assert from 'node:assert/strict';
import { AnomalySpikeDetector } from '../src/lib/anomaly-spike-detector.js';

test('large steady finite volumes keep baseline statistics finite and detect spikes', () => {
  const detector = new AnomalySpikeDetector(10, 2.5);
  for (let i = 0; i < 5; i++) {
    detector.recordObservation({ timestamp: 1000 + i, volumeUsd: 1e308, failureRate: 0 });
  }

  const alert = detector.recordObservation({ timestamp: 1010, volumeUsd: 1.7e308, failureRate: 0 });
  assert.equal(alert.isAnomaly, true);
  assert.equal(alert.severity, 'CRITICAL');
  assert.equal(Number.isFinite(alert.movingAverageUsd), true);
  assert.equal(Number.isFinite(alert.zScore), true);
  assert.equal(alert.movingAverageUsd, 1e308);
});

test('finite baseline variance does not overflow to Infinity for large samples', () => {
  const detector = new AnomalySpikeDetector(10, 2.5);
  for (const [i, volumeUsd] of [1e200, 1.1e200, 1.2e200, 1.3e200, 1.4e200].entries()) {
    detector.recordObservation({ timestamp: 1000 + i, volumeUsd, failureRate: 0 });
  }

  const alert = detector.recordObservation({ timestamp: 1010, volumeUsd: 1e205, failureRate: 0 });
  assert.equal(alert.isAnomaly, true);
  assert.equal(alert.severity, 'CRITICAL');
  assert.equal(Number.isFinite(alert.movingAverageUsd), true);
  assert.equal(Number.isFinite(alert.zScore), true);
  assert.equal(alert.zScore > 2.5, true);
});

test('large steady baseline does not flag a small increase', () => {
  const detector = new AnomalySpikeDetector(10, 2.5);
  for (let i = 0; i < 5; i++) {
    detector.recordObservation({ timestamp: 1000 + i, volumeUsd: 1e308, failureRate: 0 });
  }

  const alert = detector.recordObservation({ timestamp: 1010, volumeUsd: 1.05e308, failureRate: 0 });
  assert.equal(alert.isAnomaly, false);
  assert.equal(alert.severity, 'LOW');
});
