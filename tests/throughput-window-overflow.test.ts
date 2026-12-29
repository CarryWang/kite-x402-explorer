import assert from 'node:assert/strict';
import test from 'node:test';
import { ThroughputCalculator } from '../src/lib/metrics/throughputCalculator.js';

test('tiny positive windows that would overflow TPS are rejected', () => {
  for (const windowMs of [Number.MIN_VALUE, 1e-320]) {
    assert.throws(() => new ThroughputCalculator(windowMs), /window/i, String(windowMs));
  }
});

test('small representable windows still report finite TPS', () => {
  const calc = new ThroughputCalculator(1e-9);
  calc.recordEvent(0);
  const stats = calc.getStats(0);
  assert.equal(stats.sampleCount, 1);
  assert.ok(Number.isFinite(stats.tps) && stats.tps > 0);
});
