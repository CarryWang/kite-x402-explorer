import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PRSubmissionModal } from '../src/components/builder/PRSubmissionModal.js';
import { buildServiceReadme } from '../src/lib/registry-submission.js';
import { dumpManifestToYaml } from '../src/services/manifest-loader.js';
import type { ServiceManifest } from '../src/types/service.js';

const manifest: ServiceManifest = {
  schema: 1, name: 'readme-check', display_name: 'README check', description: 'Fixture service for README checks.',
  maintainer: { github: 'fixture', contact: 'fixture@example.com' },
  status: 'testnet', base_url: 'https://example.com', network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'fixture', url: 'https://example.com' }, categories: ['other'],
  endpoints: [{ method: 'GET', path: '/v1/search', summary: 'Search a | b', price_usd: '0.001',
    example_request: { query: { q: 'kite' } } }],
};

const entities: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'",
};
const decode = (html: string) => html.replace(/&(?:amp|lt|gt|quot|#x27);/g, (value) => entities[value]);

function renderModal() {
  const yamlContent = dumpManifestToYaml(manifest);
  const html = renderToStaticMarkup(React.createElement(PRSubmissionModal, {
    isOpen: true, onClose: () => {}, manifest, yamlContent,
  }));
  const blocks = [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)].map((match) => decode(match[1]));
  const cli = blocks.find((block) => block.includes('cd kite-x402-services'));
  assert.ok(cli, 'the modal renders the command-line workflow');
  return { html: decode(html), cli, yamlContent };
}

const configuredShell = process.env.POSIX_SHELL;
const shell = configuredShell || (process.platform === 'win32' ? undefined : '/bin/sh');

test('the command-line workflow creates the README.md that the registry CI requires', {
  skip: !shell || !existsSync(shell) ? 'Set POSIX_SHELL to a POSIX shell on Windows' : false,
}, () => {
  const { cli, yamlContent } = renderModal();
  const root = mkdtempSync(join(tmpdir(), 'registry-submission-'));
  try {
    // Stub git and gh: cloning (or forking with --clone) makes an empty registry
    // checkout, and every git call is logged.
    const result = spawnSync(shell!, ['-c', [
      'git() { printf "%s " "$@" >> "$GIT_LOG"; printf "\\n" >> "$GIT_LOG";',
      '  if [ "$1" = clone ]; then mkdir -p kite-x402-services/services; fi; }',
      'gh() { if [ "$1 $2" = "repo fork" ]; then mkdir -p kite-x402-services/services; fi; }',
      cli,
    ].join('\n')], { cwd: root, encoding: 'utf8', timeout: 5000, env: { ...process.env, GIT_LOG: 'git.log' } });
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);

    const dir = join(root, 'kite-x402-services', 'services', manifest.name);
    assert.equal(readFileSync(join(dir, 'service.yaml'), 'utf8'), yamlContent + '\n');
    // Same rule as scripts/validate.mjs in gokite-ai/kite-x402-services:
    // `services/${dir}/README.md is required`.
    assert.ok(existsSync(join(dir, 'README.md')), 'services/<name>/README.md exists');
    assert.equal(readFileSync(join(dir, 'README.md'), 'utf8'), buildServiceReadme(manifest));

    const calls = readFileSync(join(root, 'kite-x402-services', 'git.log'), 'utf8').split('\n');
    const commit = calls.findIndex((line) => line.startsWith('commit '));
    const staged = calls.slice(0, commit).filter((line) => line.startsWith('add ')).join(' ');
    assert.ok(commit > 0, 'the workflow commits');
    assert.match(staged, /services\/readme-check\/README\.md/, 'README.md is staged before the commit');
    assert.match(staged, /services\/readme-check\/service\.yaml/, 'service.yaml is staged before the commit');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the web-editor method tells the author to add README.md before opening the PR', () => {
  const { html } = renderModal();
  assert.match(html, /registry CI also requires <code>services\/readme-check\/README\.md<\/code>/);
  assert.ok(html.includes(buildServiceReadme(manifest)), 'the README to add is shown in full');
});

test('the starter README describes the manifest and keeps table cells intact', () => {
  const readme = buildServiceReadme(manifest);
  assert.match(readme, /^# README check\n\nFixture service for README checks\.\n/);
  assert.match(readme, /\| Network \| Kite testnet \(`eip155:2368`\), paid in pieUSD \|/);
  assert.match(readme, /\| GET \| `\/v1\/search` \| 0\.001 \| Search a \\\| b \|/);
  assert.ok(readme.includes("curl --globoff -i -X 'GET' 'https://example.com/v1/search?q=kite'"));
  const mainnet = buildServiceReadme({ ...manifest, network: 'eip155:2366', base_url: undefined });
  assert.match(mainnet, /Kite mainnet \(`eip155:2366`\), paid in USDC\.e/);
  assert.doesNotMatch(mainnet, /## Try it/);
});

test('README probes the documented POST once with its example request', {
  skip: !shell || !existsSync(shell),
}, () => {
  const readme = buildServiceReadme({ ...manifest, endpoints: [{
    ...manifest.endpoints[0], method: 'POST',
    example_request: { query: { q: 'a & b' }, headers: { 'X-Mode': 'demo' }, body: { text: "Kite's API" } },
  }] });
  const command = readme.split('```bash\n')[1].split('\n```')[0];
  const result = spawnSync(shell!, ['-c', 'curl() { printf "%s\\n" "$@"; }\n' + command], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split('\n'), [
    '--globoff', '-i', '-X', 'POST', 'https://example.com/v1/search?q=a+%26+b',
    '-H', 'Accept: application/json', '-H', 'X-Mode: demo', '-H', 'Content-Type: application/json',
    '-d', JSON.stringify({ text: "Kite's API" }),
  ]);
});

test('README probe respects the documented Accept header', () => {
  const readme = buildServiceReadme({ ...manifest, endpoints: [{
    ...manifest.endpoints[0], example_request: { headers: { accept: 'text/csv' } },
  }] });
  const command = readme.split('```bash\n')[1].split('\n```')[0];
  assert.match(command, /accept: text\/csv/);
  assert.doesNotMatch(command, /accept: application\/json/i);
});

test('README table cells keep CR, LF and CRLF inside a single row', () => {
  const endpoint = manifest.endpoints[0];
  const readme = buildServiceReadme({
    ...manifest,
    upstream: { ...manifest.upstream, name: 'Data\rSource' },
    endpoints: [
      { ...endpoint, summary: 'Search\ra\nb\r\nc | d' },
      { ...endpoint, path: '/v1/next', summary: 'Next result' },
    ],
  });
  assert.ok(readme.includes('| Upstream | Data Source (https://example.com) |\n'));
  assert.ok(readme.includes(
    '| GET | `/v1/search` | 0.001 | Search a b c \\| d |\n' +
    '| GET | `/v1/next` | 0.001 | Next result |\n',
  ));
});
