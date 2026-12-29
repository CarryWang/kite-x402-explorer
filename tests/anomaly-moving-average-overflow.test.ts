import assert from 'node:assert/strict';
import test from 'node:test';
import { AnomalySpikeDetector } from '../src/lib/anomaly-spike-detector.js';

function warmed(volumes: number[]): AnomalySpikeDetector {
  const detector = new AnomalySpikeDetector(10, 2.5);
  for (const [i, volumeUsd] of volumes.entries()) {
    detector.recordObservation({ timestamp: 1000 + i, volumeUsd, failureRate: 0 });
  }
  return detector;
}

test('large finite volume samples keep the moving average finite', () => {
  const detector = warmed([1e308, 1e308, 1e308, 1e308, 1e308, 1e308]);
  const alert = detector.recordObservation({ timestamp: 2000, volumeUsd: 1e308, failureRate: 0 });
  assert.equal(Number.isFinite(alert.movingAverageUsd), true);
  assert.equal(alert.movingAverageUsd, 1e308);
  assert.equal(Number.isFinite(alert.zScore), true);
});

test('mixed large and small volume samples average without overflowing the sum', () => {
  const detector = warmed([1e308, 1e308, 0, 0, 0, 0]);
  const alert = detector.recordObservation({ timestamp: 2000, volumeUsd: 0, failureRate: 0 });
  assert.equal(Number.isFinite(alert.movingAverageUsd), true);
  assert.equal(alert.movingAverageUsd, 2 * (1e308 / 6));
  assert.equal(Number.isNaN(alert.zScore), false);
});

test('ordinary moving averages keep rounding to 2 decimals', () => {
  const detector = warmed([100, 100, 100, 100, 100, 100]);
  const alert = detector.recordObservation({ timestamp: 2000, volumeUsd: 105, failureRate: 0 });
  assert.equal(alert.movingAverageUsd, 100);
  assert.equal(alert.zScore, 1);
  assert.equal(alert.isAnomaly, false);
});
