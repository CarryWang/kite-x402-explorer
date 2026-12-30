import assert from 'node:assert/strict';
import test from 'node:test';
import { isProbeResult } from '../src/types/probe.js';

const observed = {
  kind: 'observed',
  source: 'live',
  serviceName: 'open-meteo-weather',
  checkedAt: '2026-12-22T01:00:00Z',
  endpoint: 'https://weather.sandbox.gokite.ai/healthz',
  httpStatus: 200,
  network: 'eip155:2368',
  asset: '0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A',
  networkMatched: true,
  assetMatched: true,
  facilitatorReachable: true,
};

test('probe results require a non-blank service name and observed endpoint', () => {
  assert.equal(isProbeResult(observed), true);
  for (const serviceName of ['', '   ', '\t\n']) {
    assert.equal(isProbeResult({ ...observed, serviceName }), false, JSON.stringify(serviceName));
    assert.equal(isProbeResult({
      kind: 'unavailable', source: 'none', serviceName,
      checkedAt: observed.checkedAt, reason: 'probe_busy',
    }), false, JSON.stringify(serviceName));
  }
  for (const endpoint of ['', '   ', '\n']) {
    assert.equal(isProbeResult({ ...observed, endpoint }), false, JSON.stringify(endpoint));
  }
});

test('observed probe results reject blank network and asset identifiers', () => {
  for (const field of ['network', 'asset'] as const) {
    for (const value of ['', '   ', '\t\n']) {
      assert.equal(
        isProbeResult({ ...observed, [field]: value }),
        false,
        `${field}=${JSON.stringify(value)}`,
      );
    }
  }
});
