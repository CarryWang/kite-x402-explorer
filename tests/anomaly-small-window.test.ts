import test from 'node:test';
import assert from 'node:assert/strict';
import { AnomalySpikeDetector } from '../src/lib/anomaly-spike-detector.js';

test('a small detector window still raises volume spike alerts once filled', () => {
  const detector = new AnomalySpikeDetector(3, 2.5);
  for (let i = 0; i < 3; i++) {
    detector.recordObservation({ timestamp: 1000 + i, volumeUsd: 100, failureRate: 0 });
  }

  const alert = detector.recordObservation({ timestamp: 1010, volumeUsd: 1000, failureRate: 0 });
  assert.equal(alert.isAnomaly, true);
  assert.equal(alert.severity, 'CRITICAL');
  assert.equal(alert.movingAverageUsd, 100);
});

test('a single-observation window evaluates each new sample against the retained one', () => {
  const detector = new AnomalySpikeDetector(1, 2.5);
  detector.recordObservation({ timestamp: 1000, volumeUsd: 100, failureRate: 0 });

  const steady = detector.recordObservation({ timestamp: 1010, volumeUsd: 100, failureRate: 0 });
  assert.equal(steady.isAnomaly, false);

  const spike = detector.recordObservation({ timestamp: 1020, volumeUsd: 1000, failureRate: 0 });
  assert.equal(spike.isAnomaly, true);
  assert.equal(spike.movingAverageUsd, 100);
});
