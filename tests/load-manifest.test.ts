import assert from 'node:assert/strict';
import test from 'node:test';
import { MAX_MANIFEST_BYTES, readManifestText } from '../src/lib/load-manifest.ts';
import { dumpManifestToYaml, parseAndValidateManifest } from '../src/services/manifest-loader.ts';

const FILE = `# Written by hand, the way services/<name>/service.yaml files are.
schema: 1
name: river-levels
display_name: River Levels
description: >-
  Current water levels for public river gauges, refreshed every
  fifteen minutes and priced per call.
maintainer:
  github: river-dev
status: testnet
base_url: https://rivers.example.com
network: eip155:2368
pay_to: "0x1111111111111111111111111111111111111111"
upstream:
  name: Gauges
  url: https://gauges.example.com
  requires_api_key: false
  terms_url: https://gauges.example.com/terms
source: typescript-express
endpoints:
  - method: GET
    path: /v1/level
    summary: Latest level for one gauge.
    price_usd: "0.001"
    example_request:
      query: { gauge: "42", since: 2026-12-01 }
    pitfalls:
      - "Unknown gauges return 404"
categories: [data]
tags: [rivers]
`;

test('a hand-written service.yaml loads with the fields the builder has no control for', () => {
  const result = readManifestText(FILE);
  assert.ok(result.ok);
  assert.equal(result.manifest.name, 'river-levels');
  // Exported again, nothing but comments and layout is lost.
  const again = parseAndValidateManifest(dumpManifestToYaml(result.manifest));
  assert.deepEqual(again.manifest, result.manifest);
  assert.equal(again.manifest?.upstream.terms_url, 'https://gauges.example.com/terms');
  assert.deepEqual(again.manifest?.endpoints[0].pitfalls, ['Unknown gauges return 404']);
  assert.equal(again.manifest?.endpoints[0].example_request?.query?.since, '2026-12-01');
});

test('CRLF files and a pasted byte order mark load', () => {
  assert.ok(readManifestText(`\uFEFF${FILE.replaceAll('\n', '\r\n')}`).ok);
});

test('every schema problem is listed with its path', () => {
  const result = readManifestText(FILE.replace(/pay_to: "(.*)"/, 'pay_to: $1').replace('price_usd: "0.001"', 'price_usd: 0.001'));
  assert.ok(!result.ok);
  assert.ok(result.problems.some((p) => p.startsWith('/pay_to: must be string')), result.problems.join('\n'));
  assert.ok(result.problems.some((p) => p.startsWith('/endpoints/0/price_usd: must be string')), result.problems.join('\n'));
});

test('a YAML syntax error names the line', () => {
  const result = readManifestText(FILE.replace('status: testnet', 'status: testnet\n  oops: ['));
  assert.ok(!result.ok);
  assert.match(result.problems[0], /\(11:\d+\)/);
});

test('text that is not a manifest is refused', () => {
  for (const text of ['', 'hello', '- a', 'null']) assert.equal(readManifestText(text).ok, false, JSON.stringify(text));
  const large = readManifestText(`${FILE}# ${'x'.repeat(MAX_MANIFEST_BYTES)}`);
  assert.ok(!large.ok);
  assert.match(large.problems[0], /64 KiB/);
});
