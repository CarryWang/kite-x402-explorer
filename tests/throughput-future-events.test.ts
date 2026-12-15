import test from 'node:test';
import assert from 'node:assert/strict';
import { ThroughputCalculator } from '../src/lib/metrics/throughputCalculator.js';
test('early stats exclude future records without permanently deleting them', () => {
  const metrics = new ThroughputCalculator(1000);
  metrics.recordEvent(100);
  metrics.recordEvent(200);
  assert.equal(metrics.getStats(150).sampleCount, 1);
  assert.equal(metrics.getStats(250).sampleCount, 2);
});
test('future records stay excluded until arrival and expired records are still evicted', () => {
  const metrics = new ThroughputCalculator(1000);
  metrics.recordEvent(100);
  metrics.recordEvent(3000);
  assert.equal(metrics.getStats(2000).sampleCount, 0);
  assert.equal(metrics.getStats(3000).sampleCount, 1);
});
