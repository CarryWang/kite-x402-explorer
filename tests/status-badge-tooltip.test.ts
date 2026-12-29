import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { StatusBadge } from '../src/components/common/StatusBadge.tsx';
import type { ServiceHealthStatus } from '../src/types/health.ts';

const healthy: ServiceHealthStatus = {
  serviceName: 'weather',
  status: 'healthy',
  latencyMs: 42,
  httpStatus: 200,
  networkMatched: true,
  assetMatched: true,
  facilitatorReachable: true,
  lastCheckedAt: '2026-12-20T00:00:00.000Z',
  endpointChecked: 'https://weather.example/healthz',
};

const render = (health?: ServiceHealthStatus | null) => renderToStaticMarkup(
  React.createElement(StatusBadge, { health }),
);

test('tooltip includes the last check time when the probe timestamp is valid', () => {
  const html = render(healthy);
  assert.match(html, /title="Healthy \(42ms\)\nLast check /);
});

test('tooltip omits malformed and impossible last check timestamps instead of showing Invalid Date', () => {
  for (const lastCheckedAt of ['not a date', '2026-02-30T00:00:00Z', '2026-12-20T00:00:00+00:00']) {
    const html = render({
      ...healthy,
      status: 'unavailable',
      latencyMs: 0,
      httpStatus: null,
      details: 'Invalid probe timestamp',
      lastCheckedAt,
    });
    assert.match(html, /title="Probe unavailable\nInvalid probe timestamp"/);
    assert.doesNotMatch(html, /Invalid Date|Last check/);
  }
});
