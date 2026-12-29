import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSwarmSnippet } from '../src/components/common/CodeSnippetGenerator.js';
import { buildStreamChannelSnippet } from '../src/lib/stream-channel-snippet.js';
import type { ServiceEndpoint, ServiceManifest } from '../src/types/service.js';

const service: ServiceManifest = {
  schema: 1, name: 'copy-warning-test', display_name: 'Copy warning test', description: 'Fixture',
  maintainer: { github: 'fixture', contact: 'fixture@example.com' },
  status: 'testnet', base_url: 'https://example.com', network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'fixture', url: 'https://example.com' }, categories: ['other'],
  endpoints: [],
};

const endpoint: ServiceEndpoint = {
  method: 'GET', path: '/v1/search', summary: 'Fixture', price_usd: '0.001',
};

test('copied Swarm and State Channel snippets carry the local-prototype warning', () => {
  const swarm = buildSwarmSnippet(service, endpoint);
  assert.match(swarm, /^\/\/ Local prototype only: this Swarm task shape is illustrative, not a published Kite SDK or service schema\./);
  assert.doesNotMatch(swarm, /^\/\/ Kite Agent Swarm/);

  const channel = buildStreamChannelSnippet(service, 2368);
  assert.match(channel, /^\/\/ Local prototype only: \.\/stream-channel-router is Explorer-local source, not an installable package or published Kite SDK\./);
  assert.doesNotMatch(channel, /^\/\/ Kite Stream Channel/);
});

test('mainnet snippets keep the same prototype warnings and six-decimal context', () => {
  const mainnet: ServiceManifest = { ...service, network: 'eip155:2366' };
  const swarm = buildSwarmSnippet(mainnet, endpoint);
  assert.match(swarm, /^\/\/ Local prototype only: this Swarm task shape is illustrative, not a published Kite SDK or service schema\./);

  const channel = buildStreamChannelSnippet(mainnet, 2366);
  assert.match(channel, /^\/\/ Local prototype only: \.\/stream-channel-router is Explorer-local source, not an installable package or published Kite SDK\./);
  assert.match(channel, /EIP-155: 2366/);
  assert.match(channel, /USDC\.e base units \(6 decimals\)/);
});
