import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSwarmSnippet } from '../src/components/common/CodeSnippetGenerator.tsx';
import type { ServiceEndpoint, ServiceManifest } from '../src/types/service.ts';

const service: ServiceManifest = {
  schema: 1,
  name: 'swarm-fixture',
  display_name: 'Swarm fixture',
  description: 'Fixture service for the generated swarm DAG task snippet.',
  maintainer: { github: 'fixture' },
  status: 'testnet',
  base_url: 'https://example.com',
  network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'Fixture', url: 'https://example.com' },
  categories: ['other'],
  endpoints: [],
};

const endpoint: ServiceEndpoint = {
  method: 'GET',
  path: '/v1/search',
  summary: 'Search the fixture dataset.',
  price_usd: '0.001',
};

test('swarm snippet declares reusable string fields instead of literal endpoint values', () => {
  const snippet = buildSwarmSnippet(service, endpoint);
  const taskInterface = snippet.match(/export interface SwarmAgentTask \{([\s\S]*?)\}/)?.[1];
  assert.ok(taskInterface, 'the generated snippet includes the task interface');
  assert.match(taskInterface, /\btaskId: string;/);
  assert.match(taskInterface, /\btargetEndpoint: string;/);
  assert.match(taskInterface, /\bserviceCostUsd: string;/);
  assert.match(taskInterface, /\bupstreamNetwork: string;/);
  assert.match(taskInterface, /\bdependencies: string\[\];/);
  assert.doesNotMatch(taskInterface, /\/v1\/search|0\.001|eip155:2368/);

  assert.match(snippet, /taskId: "task_swarm_fixture_exec"/);
  assert.match(snippet, /targetEndpoint: "\/v1\/search"/);
  assert.match(snippet, /serviceCostUsd: "0\.001"/);
  assert.match(snippet, /upstreamNetwork: "eip155:2368"/);
});
