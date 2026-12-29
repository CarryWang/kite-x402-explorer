import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CodeSnippetGenerator } from '../src/components/common/CodeSnippetGenerator.js';
import { generateCurlProbe } from '../src/lib/curl-snippet.js';
import type { ServiceManifest, ServiceEndpoint } from '../src/types/service.js';

const service: ServiceManifest = {
  schema: 1, name: 'curl-test', display_name: 'cURL test', description: 'Fixture',
  maintainer: { github: 'fixture', contact: 'fixture@example.com' },
  status: 'testnet', base_url: 'https://example.com', network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'fixture', url: 'https://example.com' }, categories: ['other'],
  endpoints: [],
};

function renderSnippet(endpoint: ServiceEndpoint, baseUrl = service.base_url): string {
  const html = renderToStaticMarkup(React.createElement(CodeSnippetGenerator, {
    service: { ...service, base_url: baseUrl }, endpoint,
  }));
  const code = html.match(/<pre[^>]*>([\s\S]*?)<\/pre>/)?.[1];
  assert.ok(code, 'the cURL tab renders a code block');
  const entities: Record<string, string> = {
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'",
  };
  return code.replace(/&(?:amp|lt|gt|quot|#x27);/g, value => entities[value]);
}

const configuredShell = process.env.POSIX_SHELL;
const shell = configuredShell || (process.platform === 'win32' ? undefined : '/bin/sh');

for (const fixture of [
  { name: 'explicit response format', method: 'GET', path: '/v1/search',
    headers: { aCcEpT: 'text/csv' } },
  { name: 'plain GET', method: 'GET', path: '/v1/search' },
  { name: 'empty query', method: 'GET', path: '/v1/search', query: {} },
  { name: 'query parameters', method: 'GET', path: '/v1/search', query: { q: "O'Reilly & Kite 中文" } },
  { name: 'JSON apostrophes', method: 'POST', path: '/v1/search', body: { name: "O'Reilly" } },
  { name: 'shell metacharacters', method: 'POST',
    path: '/v1/$HOME/$(printf UNEXPECTED)`printf UNEXPECTED`/"quote"/O\'Reilly',
    body: { text: '"quoted"\n$HOME $(printf UNEXPECTED) `printf UNEXPECTED` 中文' } },
  { name: 'false JSON body', method: 'POST', path: '/v1/search', body: false },
  { name: 'zero JSON body', method: 'PUT', path: '/v1/search', body: 0 },
  { name: 'null JSON body', method: 'PATCH', path: '/v1/search', body: null },
  { name: 'GET ignores body', method: 'GET', path: '/v1/search', body: { unused: true } },
  { name: 'example headers', method: 'POST', path: '/v1/search',
    headers: { 'X-Api-Version': '2', Authorization: "Bearer O'Reilly $HOME" }, body: { q: 1 } },
  { name: 'example headers on GET', method: 'GET', path: '/v1/search', headers: { 'X-Api-Version': '2' } },
  { name: 'example content type', method: 'POST', path: '/v1/search',
    headers: { 'content-type': 'application/json; charset=utf-8' }, body: { q: 1 } },
] as const) {
  test(`cURL preserves arguments for ${fixture.name}`, {
    skip: !shell || !existsSync(shell) ? 'Set POSIX_SHELL to a POSIX shell on Windows' : false,
  }, () => {
    const endpoint: ServiceEndpoint = {
      method: fixture.method, path: fixture.path, summary: 'Fixture', price_usd: '0.001',
      example_request: {
        ...('query' in fixture ? { query: fixture.query } : {}),
        ...('headers' in fixture ? { headers: fixture.headers } : {}),
        ...('body' in fixture ? { body: fixture.body } : {}),
      },
    };
    const snippet = renderSnippet(endpoint);
    const result = spawnSync(shell!, ['-c',
      'curl() { printf "%s\\0" "$@"; printf "\\0"; }\n' + snippet,
    ], { encoding: 'utf8', timeout: 5000, env: { ...process.env, HOME: 'EXPANDED_HOME' } });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const url = service.base_url + fixture.path + (fixture.name === 'query parameters'
      ? '?q=O%27Reilly+%26+Kite+%E4%B8%AD%E6%96%87' : '');
    const base = ['--globoff', '-i', '-X', fixture.method, url];
    if (fixture.name !== 'explicit response format') base.push('-H', 'Accept: application/json');
    const example = Object.entries('headers' in fixture ? fixture.headers : {}).flatMap(([k, v]) => ['-H', `${k}: ${v}`]);
    if (fixture.method !== 'GET' && 'body' in fixture) {
      if (!example.some((arg) => arg.toLowerCase().startsWith('content-type:'))) {
        example.push('-H', 'Content-Type: application/json');
      }
      example.push('-d', JSON.stringify(fixture.body));
    }
    const first = [...base, ...example];
    const second = [...base, '-H', 'PAYMENT-SIGNATURE: <base64-encoded-eip3009-authorization>', ...example];
    assert.equal(result.stdout, first.join('\0') + '\0\0' + second.join('\0') + '\0\0');
  });
}

test('cURL tab identifies its shell syntax', () => {
  const html = renderToStaticMarkup(React.createElement(CodeSnippetGenerator, {
    service, endpoint: { method: 'GET', path: '/v1/search', summary: 'Fixture', price_usd: '0.001' },
  }));
  assert.match(html, /Bash \/ POSIX shell/);
});

test('cURL sends explicitly empty headers in the probe and both snippet steps', () => {
  const endpoint: ServiceEndpoint = {
    method: 'GET', path: '/v1/search', summary: 'Fixture', price_usd: '0.001',
    example_request: { headers: { 'X-Empty': '', aCcEpT: '', 'X-Version': '2' } },
  };
  const headers = ["-H 'X-Empty;'", "-H 'aCcEpT;'", "-H 'X-Version: 2'"];
  const probe = generateCurlProbe(service, endpoint);
  const snippet = renderSnippet(endpoint);
  for (const header of headers) {
    assert.ok(probe.includes(header), header);
    assert.equal(snippet.split(header).length - 1, 2, header);
  }
  assert.doesNotMatch(snippet, /accept:/i);
});
