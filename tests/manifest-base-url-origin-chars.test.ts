import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAndValidateManifest } from '../src/services/manifest-loader.js';
import { validateServiceManifest } from '../src/services/schema-validator.js';
import type { ServiceManifest } from '../src/types/service.js';

const manifest = (base_url: string): ServiceManifest => ({
  schema: 1,
  name: 'kite-agent-solver',
  display_name: 'Agent Solver',
  description: 'Multi-step reasoning for agents, paid per request with x402 on Kite.',
  maintainer: { github: 'kite-dev' },
  status: 'testnet',
  base_url,
  network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'Inference gateway', url: 'https://api.example.com' },
  categories: ['ai'],
  endpoints: [
    {
      method: 'POST',
      path: '/v1/agent/solve',
      summary: 'Submit a reasoning problem and receive a verified answer.',
      price_usd: '0.005',
      example_request: { body: { task: 'Compare two pools.' } },
    },
  ],
});

test('base_url schema accepts HTTPS origins only, without query, fragment, credentials or backslashes', () => {
  for (const base_url of [
    'https://api.example.com?debug=1',
    'https://api.example.com#section',
    'https://user@api.example.com',
    'https://api.example.com\\path',
  ]) {
    assert.equal(validateServiceManifest(manifest(base_url)).valid, false, base_url);
  }
  for (const base_url of ['https://api.example.com', 'https://api.example.com:8443', 'https://[2606:4700::1111]']) {
    assert.equal(validateServiceManifest(manifest(base_url)).valid, true, base_url);
  }
});

test('YAML manifests with a base_url query string are rejected too', () => {
  const result = parseAndValidateManifest(`schema: 1
name: kite-agent-solver
display_name: Agent Solver
description: Multi-step reasoning for agents, paid per request with x402 on Kite.
maintainer: { github: kite-dev }
status: testnet
base_url: https://api.example.com?debug=1
network: eip155:2368
pay_to: "0x1111111111111111111111111111111111111111"
upstream: { name: Inference gateway, url: https://api.example.com }
categories: [ai]
endpoints:
  - method: POST
    path: /v1/agent/solve
    summary: Submit a reasoning problem and receive a verified answer.
    price_usd: "0.005"
    example_request: { body: { task: Compare two pools. } }
`);
  assert.equal(result.success, false);
});
