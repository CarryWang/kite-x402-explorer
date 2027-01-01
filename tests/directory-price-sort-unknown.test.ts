import assert from 'node:assert/strict';
import test from 'node:test';
import { queryDirectory, type DirectoryQuery } from '../src/lib/directory-query.js';
import type { ServiceManifest } from '../src/types/service.js';

const ep = (price_usd: string) => ({ method: 'GET' as const, path: '/v1/x', summary: 'x', price_usd });
const service = (name: string, endpoints: ServiceManifest['endpoints']): ServiceManifest => ({
  schema: 1, name, display_name: name, description: `${name} service`,
  maintainer: { github: 'demo' }, status: 'testnet',
  base_url: `https://${name}.example.com`, network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name, url: 'https://example.com' }, endpoints, categories: ['other'],
});
const query = (sortBy: DirectoryQuery['sortBy']): DirectoryQuery => ({
  network: 'all', status: 'all', category: 'all', health: 'all', search: '', sortBy,
});
const names = (list: ServiceManifest[]) => list.map((s) => s.name);

test('services without a usable price sort last in both price directions', () => {
  const services = [
    service('no-endpoints', []),
    service('dear', [ep('0.01')]),
    service('bad-price', [ep('soon')]),
    service('cheap', [ep('0.001')]),
    service('negative', [ep('-1')]),
  ];
  assert.deepEqual(names(queryDirectory(services, {}, query('price-asc'))).slice(0, 2), ['cheap', 'dear']);
  assert.deepEqual(names(queryDirectory(services, {}, query('price-desc'))).slice(0, 2), ['dear', 'cheap']);
  for (const sortBy of ['price-asc', 'price-desc'] as const) {
    assert.deepEqual(
      names(queryDirectory(services, {}, query(sortBy))).slice(2).sort(),
      ['bad-price', 'negative', 'no-endpoints'],
    );
  }
});

test('a usable endpoint price counts even beside an unusable one', () => {
  const services = [service('mixed', [ep(''), ep('0.005')]), service('cheap', [ep('0.001')])];
  assert.deepEqual(names(queryDirectory(services, {}, query('price-asc'))), ['cheap', 'mixed']);
  assert.deepEqual(names(queryDirectory(services, {}, query('price-desc'))), ['mixed', 'cheap']);
});
