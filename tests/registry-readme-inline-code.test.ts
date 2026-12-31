import assert from 'node:assert/strict';
import test from 'node:test';
import { buildServiceReadme } from '../src/lib/registry-submission.js';
import type { ServiceManifest } from '../src/types/service.js';

const manifest: ServiceManifest = {
  schema: 1,
  name: 'readme-code-span',
  display_name: 'README code span',
  description: 'Fixture service for Markdown inline code escaping checks.',
  maintainer: { github: 'fixture' },
  status: 'testnet',
  network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'Fixture', url: 'https://example.com' },
  categories: ['other'],
  endpoints: [{
    method: 'GET',
    path: '/v1/co`de',
    summary: 'Endpoint whose path contains backticks allowed by the manifest schema.',
    price_usd: '0.001',
  }],
};

test('README endpoint paths containing backticks use a safe inline code fence', () => {
  const readme = buildServiceReadme(manifest);
  const row = readme.split('\n').find((line) => line.includes('/v1/co`de'));
  assert.equal(row, '| GET | ``/v1/co`de`` | 0.001 | Endpoint whose path contains backticks allowed by the manifest schema. |');
});

test('README endpoint paths ending in a backtick are padded inside the code span', () => {
  const readme = buildServiceReadme({
    ...manifest,
    endpoints: [{ ...manifest.endpoints[0], path: '/v1/edges`' }],
  });
  const row = readme.split('\n').find((line) => line.includes('/v1/edges`'));
  assert.equal(row, '| GET | `` /v1/edges` `` | 0.001 | Endpoint whose path contains backticks allowed by the manifest schema. |');
});
