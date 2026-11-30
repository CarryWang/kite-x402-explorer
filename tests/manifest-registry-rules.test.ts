import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAndValidateManifest } from '../src/services/manifest-loader.ts';
import { isServiceManifest, validateServiceManifest } from '../src/services/schema-validator.ts';
import type { ServiceManifest } from '../src/types/service.ts';

// Shaped like the builder's default (testnet) template.
const testnet = (): ServiceManifest => ({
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

// What the builder's "Add endpoint" button appends: no example_request.
const added = { method: 'GET' as const, path: '/v1/endpoint-2', summary: 'Endpoint summary describing operation output.', price_usd: '0.001' };

test('a deployed service with an endpoint lacking example_request fails, as the registry CI does', () => {
  for (const status of ['testnet', 'live'] as const) {
    const manifest = { ...testnet(), status, ...(status === 'live' ? { network: 'eip155:2366' as const } : {}), endpoints: [...testnet().endpoints, added] };
    const result = validateServiceManifest(manifest);
    assert.equal(result.valid, false, status);
    assert.deepEqual(result.errors.map((e) => e.path), ['/endpoints/1/example_request']);
    assert.match(result.errors[0].message, /GET \/v1\/endpoint-2 needs example_request/);
    assert.equal(isServiceManifest(manifest), false);
  }
});

test('a draft may omit example_request', () => {
  const draft = { ...testnet(), status: 'draft' as const, endpoints: [added] };
  delete (draft as Partial<ServiceManifest>).base_url;
  assert.deepEqual(validateServiceManifest(draft), { valid: true, errors: [] });
});

test('the same method and path twice is rejected; the same path with another method is fine', () => {
  const [first] = testnet().endpoints;
  const duplicate = validateServiceManifest({ ...testnet(), endpoints: [first, { ...first, summary: 'Same route described a second time here.' }] });
  assert.equal(duplicate.valid, false);
  assert.deepEqual(duplicate.errors.map((e) => e.path), ['/endpoints/1']);
  assert.match(duplicate.errors[0].message, /duplicate endpoint POST \/v1\/agent\/solve/);

  assert.equal(validateServiceManifest({ ...testnet(), endpoints: [first, { ...first, method: 'GET' }] }).valid, true);
});

test('YAML pasted into the loader gets the same rules', () => {
  const yaml = `schema: 1
name: kite-agent-solver
display_name: Agent Solver
description: Multi-step reasoning for agents, paid per request with x402 on Kite.
maintainer: { github: kite-dev }
status: testnet
base_url: https://solver.example.com
network: eip155:2368
pay_to: "0x1111111111111111111111111111111111111111"
upstream: { name: Inference gateway, url: https://api.example.com }
categories: [ai]
endpoints:
  - { method: GET, path: /v1/quote, summary: Returns a quote for the given pair., price_usd: "0.001" }
`;
  const result = parseAndValidateManifest(yaml);
  assert.equal(result.success, false);
  assert.match(result.error ?? '', /needs example_request/);
});
