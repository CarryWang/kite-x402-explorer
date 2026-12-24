import assert from 'node:assert/strict';
import test from 'node:test';
import { aggregateProbeMetrics, type EndpointProbeResult } from '../src/lib/multicall-health-aggregator.ts';

function probe(latencyMs: number): EndpointProbeResult {
  return {
    serviceName: 'local',
    endpointPath: '/v1/task',
    status: 'healthy',
    statusCode: 402,
    latencyMs,
    has402Header: true,
  };
}

test('large finite latency samples keep the rolled average finite', () => {
  const single = aggregateProbeMetrics([probe(1e308)]);
  assert.equal(single.averageLatencyMs, 1e308);

  const pair = aggregateProbeMetrics([probe(1e308), probe(1e308)]);
  assert.equal(pair.averageLatencyMs, 1e308);

  const mixed = aggregateProbeMetrics([probe(1e308), probe(0)]);
  assert.equal(mixed.averageLatencyMs, 5e307);
});

test('normal latency averages still round to one decimal place', () => {
  assert.equal(aggregateProbeMetrics([probe(20), probe(31)]).averageLatencyMs, 25.5);
  assert.equal(aggregateProbeMetrics([probe(10), probe(10), probe(11)]).averageLatencyMs, 10.3);
});
