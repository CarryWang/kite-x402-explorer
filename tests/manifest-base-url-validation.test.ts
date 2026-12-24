import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAndValidateManifest } from '../src/services/manifest-loader.js';
import { validateServiceManifest } from '../src/services/schema-validator.js';
import type { ServiceManifest } from '../src/types/service.js';

const validManifest = (): ServiceManifest => ({
  schema: 1,
  name: 'kite-agent-solver',
  display_name: 'Agent Solver',
  description: 'Multi-step reasoning for agents, paid per request with x402 on Kite.',
  maintainer: { github: 'kite-dev' },
  status: 'testnet',
  base_url: 'https://solver.example.com',
  network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'Inference gateway', url: 'https://api.example.com' },
  categories: ['ai'],
  endpoints: [{
    method: 'POST',
    path: '/v1/agent/solve',
    summary: 'Submit a reasoning problem and receive a verified answer.',
    price_usd: '0.005',
    example_request: { body: { task: 'Compare two pools.' } },
  }],
});

test('manifest validation rejects base_url values that the builder rejects', () => {
  for (const baseUrl of [
    'https://api.example.com?preview',
    'https://api.example.com#section',
    'https://user@api.example.com',
    'https://api.example.com\\path',
    'https://api.example.com:65536',
  ]) {
    const result = validateServiceManifest({ ...validManifest(), base_url: baseUrl });
    assert.equal(result.valid, false, baseUrl);
    assert.deepEqual(result.errors.map((error) => error.path), ['/base_url'], baseUrl);
    assert.match(result.errors[0].message, /https origin only/, baseUrl);
  }
});

test('manifest validation keeps accepting valid HTTPS origins and an absent draft base_url', () => {
  for (const baseUrl of ['https://api.example.com', 'https://api.example.com:8443', 'https://[::1]:8443']) {
    assert.deepEqual(validateServiceManifest({ ...validManifest(), base_url: baseUrl }), { valid: true, errors: [] }, baseUrl);
  }
  const draft = { ...validManifest(), status: 'draft' as const };
  delete draft.base_url;
  assert.equal(validateServiceManifest(draft).valid, true);
});

test('YAML manifest validation applies the same base_url rules', () => {
  const yaml = `schema: 1
name: kite-agent-solver
display_name: Agent Solver
description: Multi-step reasoning for agents, paid per request with x402 on Kite.
maintainer: { github: kite-dev }
status: testnet
base_url: https://user@api.example.com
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
`;
  const result = parseAndValidateManifest(yaml);
  assert.equal(result.success, false);
  assert.match(result.error ?? '', /\/base_url: Use the https origin only/);
});

test('draft services may omit base_url but still cannot use a malformed one', () => {
  const draft = { ...validManifest(), status: 'draft' as const };
  delete draft.base_url;
  assert.equal(validateServiceManifest(draft).valid, true);
  assert.equal(validateServiceManifest({ ...draft, base_url: 'https://api.example.com?preview' }).valid, false);
});
