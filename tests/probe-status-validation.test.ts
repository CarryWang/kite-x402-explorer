import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateEndpointProbe } from '../src/lib/multicall-health-aggregator.js';

const target = { serviceName: 'local', endpointPath: '/v1/task', url: 'https://service.example/v1/task' };

test('probe evaluation rejects invalid simulated HTTP status codes', () => {
  for (const status of [-1, 0, 99, 600, 999, 200.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => evaluateEndpointProbe(target, 10, status), RangeError, String(status));
  }
});

test('probe evaluation rejects invalid expected HTTP status codes', () => {
  for (const expectedStatus of [-1, 99, 600, 200.5, Number.NaN, Number.NEGATIVE_INFINITY]) {
    assert.throws(() => evaluateEndpointProbe({ ...target, expectedStatus }, 10, 402), RangeError, String(expectedStatus));
  }
});

test('valid HTTP status codes retain the existing probe evaluation', () => {
  assert.equal(evaluateEndpointProbe(target, 10, 402, true).status, 'healthy');
  assert.equal(evaluateEndpointProbe(target, 10, 200, false).status, 'healthy');
  assert.equal(evaluateEndpointProbe({ ...target, expectedStatus: 204 }, 10, 204, false).status, 'healthy');
  assert.doesNotThrow(() => evaluateEndpointProbe({ ...target, expectedStatus: 599 }, 10, 599, false));
});
