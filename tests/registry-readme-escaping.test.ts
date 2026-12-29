import assert from 'node:assert/strict';
import test from 'node:test';
import { buildServiceReadme } from '../src/lib/registry-submission.js';
import type { ServiceManifest } from '../src/types/service.js';

const manifest: ServiceManifest = {
  schema: 1,
  name: 'readme-escaping',
  display_name: 'README escaping',
  description: 'Fixture service for Markdown table escaping checks.',
  maintainer: { github: 'fixture' },
  status: 'testnet',
  network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'Fixture', url: 'https://example.com' },
  categories: ['other'],
  endpoints: [{
    method: 'GET',
    path: '/v1/search',
    summary: String.raw`Path C:\temp \| pipe`,
    price_usd: '0.001',
  }],
};

test('README table cells escape backslashes before pipes so rows cannot split', () => {
  const readme = buildServiceReadme(manifest);
  const row = readme.split('\n').find((line) => line.includes('/v1/search'));
  assert.equal(row, '| GET | `/v1/search` | 0.001 | Path C:\\\\temp \\\\\\| pipe |');
  const cells = row!.split(/(?<!\\)(?:\\\\)*\|/);
  assert.equal(cells.length, 6, 'one leading and trailing empty cell around four columns');
});
