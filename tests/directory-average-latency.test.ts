import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DirectoryView } from '../src/components/directory/DirectoryView.tsx';
import type { ServiceManifest } from '../src/types/service.ts';
import type { HealthStatusType, ServiceHealthStatus } from '../src/types/health.ts';

(globalThis as { React?: typeof React }).React = React;

const service = (name: string): ServiceManifest => ({
  name,
  display_name: name,
  description: 'Fixture service for the directory latency summary.',
  provider: { name: 'Fixture' },
  base_url: 'https://example.com',
  network: 'eip155:2368',
  categories: ['web'],
  status: 'testnet',
  endpoints: [{ method: 'GET', path: '/a', summary: 'A', price_usd: '0.001' }],
} as ServiceManifest);

const health = (serviceName: string, status: HealthStatusType, latencyMs: number): ServiceHealthStatus => ({
  serviceName, status, latencyMs, httpStatus: status === 'down' ? null : 200,
  networkMatched: status !== 'down', assetMatched: status !== 'down', facilitatorReachable: status !== 'down',
  lastCheckedAt: '2026-12-12T00:00:00.000Z', endpointChecked: 'https://example.com/healthz',
});

/** The text of the "Avg Latency" summary, without markup. */
function averageLatency(results: ServiceHealthStatus[]): string {
  const markup = renderToStaticMarkup(React.createElement(DirectoryView, {
    services: results.map((r) => service(r.serviceName)),
    healthMap: Object.fromEntries(results.map((r) => [r.serviceName, r])),
    isProbing: false, onRunBatchProbe: () => {}, autoRefreshInterval: 0, onChangeAutoRefresh: () => {},
    selectedNetwork: 'all', onSelectService: () => {}, onOpenPlayground: () => {},
  }));
  const match = /Avg Latency:.*?<strong[^>]*>(.*?)<\/strong>/s.exec(markup);
  assert.ok(match, 'the average latency summary is rendered');
  return match[1];
}

test('a timed-out probe does not inflate the average latency', () => {
  assert.equal(averageLatency([health('fast', 'healthy', 100), health('gone', 'down', 4500)]), '100ms');
});

test('a probe that failed at once does not deflate the average latency', () => {
  assert.equal(averageLatency([health('slow', 'degraded', 900), health('refused', 'down', 2)]), '900ms');
});

test('healthy and degraded services are both averaged', () => {
  assert.equal(averageLatency([health('one', 'healthy', 100), health('two', 'degraded', 900)]), '500ms');
});

test('no average is shown when every probe failed', () => {
  assert.equal(averageLatency([health('a', 'down', 3), health('b', 'down', 4500)]), '--');
});
