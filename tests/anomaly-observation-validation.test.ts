import test from 'node:test';
import assert from 'node:assert/strict';
import { AnomalySpikeDetector, type VolumeObservation } from '../src/lib/anomaly-spike-detector.js';

test('rejects malformed observations with a validation error instead of a TypeError', () => {
  const detector = new AnomalySpikeDetector();
  for (const obs of [null, undefined, 42, 'observation', []]) {
    assert.throws(
      () => detector.recordObservation(obs as unknown as VolumeObservation),
      (error: unknown) => error instanceof Error && !(error instanceof TypeError) &&
        /Invalid volume observation/.test(error.message),
    );
  }
});

test('rejects observations with a negative timestamp', () => {
  const detector = new AnomalySpikeDetector();
  for (const timestamp of [-1, -1000, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(
      () => detector.recordObservation({ timestamp, volumeUsd: 100, failureRate: 0 }),
      /Invalid volume observation/,
    );
  }
});

test('valid observations still produce alerts and populate the baseline', () => {
  const detector = new AnomalySpikeDetector(5);
  for (let i = 0; i < 5; i++) {
    const alert = detector.recordObservation({ timestamp: 1000 + i, volumeUsd: 100, failureRate: 0 });
    assert.equal(alert.isAnomaly, false);
  }
  const spike = detector.recordObservation({ timestamp: 1010, volumeUsd: 1000, failureRate: 0 });
  assert.equal(spike.isAnomaly, true);
  assert.equal(spike.severity, 'CRITICAL');
});
