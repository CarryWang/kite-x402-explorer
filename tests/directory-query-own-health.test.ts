import assert from 'node:assert/strict';
import test from 'node:test';
import { queryDirectory, type DirectoryQuery } from '../src/lib/directory-query.js';
import type { ServiceHealthStatus } from '../src/types/health.js';
import type { ServiceManifest } from '../src/types/service.js';

const service = (name: string): ServiceManifest => ({
  schema: 1,
  name,
  display_name: name.toUpperCase(),
  description: `${name} service`,
  maintainer: { github: 'demo' },
  status: 'testnet',
  base_url: `https://${name}.example.com`,
  network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name, url: 'https://example.com' },
  endpoints: [{ method: 'GET', path: '/v1/x', summary: 'x', price_usd: '0.001' }],
  categories: ['other'],
});

const health = (serviceName: string, status: ServiceHealthStatus['status'], latencyMs: number): ServiceHealthStatus => ({
  serviceName,
  status,
  latencyMs,
  httpStatus: 200,
  networkMatched: true,
  assetMatched: true,
  facilitatorReachable: true,
  lastCheckedAt: '2026-12-19T00:00:00.000Z',
  endpointChecked: '/v1/x',
});

const query = (overrides: Partial<DirectoryQuery> = {}): DirectoryQuery => ({
  network: 'all',
  status: 'all',
  category: 'all',
  health: 'all',
  search: '',
  sortBy: 'name',
  ...overrides,
});

const names = (list: ServiceManifest[]) => list.map((item) => item.name);

test('inherited Object.prototype health is treated as unprobed', () => {
  const inherited = Object.create({ constructor: health('constructor', 'healthy', 5) });
  const services = [service('constructor')];

  assert.deepEqual(names(queryDirectory(services, inherited, query({ health: 'unprobed' }))), ['constructor']);
  assert.deepEqual(names(queryDirectory(services, inherited, query({ health: 'healthy' }))), []);
});

test('inherited health cannot rank a service ahead in latency sort', () => {
  const inherited = Object.create({ constructor: health('constructor', 'healthy', 1) });
  const services = [service('constructor'), service('normal')];
  const healthMap = Object.assign(inherited, { normal: health('normal', 'healthy', 120) });

  assert.deepEqual(
    names(queryDirectory(services, healthMap, query({ sortBy: 'latency-asc' }))),
    ['normal', 'constructor'],
  );
});

test('own constructor health observations are still honored', () => {
  const own: Record<string, ServiceHealthStatus> = {};
  Object.defineProperty(own, 'constructor', { value: health('constructor', 'healthy', 12) });
  const services = [service('constructor'), service('normal')];

  assert.deepEqual(names(queryDirectory(services, own, query({ health: 'healthy' }))), ['constructor']);
  assert.deepEqual(names(queryDirectory(services, own, query({ health: 'unprobed' }))), ['normal']);
  assert.deepEqual(
    names(queryDirectory(services, own, query({ sortBy: 'latency-asc' }))),
    ['constructor', 'normal'],
  );
});
