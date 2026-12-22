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
  schema: 1,
  name: 'heredoc-check',
  display_name: 'Heredoc check',
  description: 'Fixture service for heredoc checks.\nREADME_EOF\ntouch injected-marker',
  maintainer: { github: 'fixture' },
  status: 'testnet',
  base_url: 'https://example.com',
  network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'fixture', url: 'https://example.com' },
  categories: ['other'],
  endpoints: [{
    method: 'GET',
    path: '/v1/search',
    summary: 'Search things for heredoc tests.',
    price_usd: '0.001',
    example_request: { query: { q: 'kite' } },
  }],
};

const entities: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'",
};
const decode = (html: string) => html.replace(/&(?:amp|lt|gt|quot|#x27);/g, (value) => entities[value]);

function renderCli(yamlContent: string): string {
  const html = renderToStaticMarkup(React.createElement(PRSubmissionModal, {
    isOpen: true, onClose: () => {}, manifest, yamlContent,
  }));
  const blocks = [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)].map((match) => decode(match[1]));
  const cli = blocks.find((block) => block.includes('cd kite-x402-services'));
  assert.ok(cli, 'the modal renders the command-line workflow');
  return cli;
}

const configuredShell = process.env.POSIX_SHELL;
const shell = configuredShell || (process.platform === 'win32' ? undefined : '/bin/sh');

function runCli(cli: string, root: string) {
  return spawnSync(shell!, ['-c', [
    'git() { printf "%s " "$@" >> "$GIT_LOG"; printf "\\n" >> "$GIT_LOG";',
    '  if [ "$1" = clone ]; then mkdir -p kite-x402-services/services; fi; }',
    'gh() { if [ "$1 $2" = "repo fork" ]; then mkdir -p kite-x402-services/services; fi; }',
    cli,
  ].join('\n')], { cwd: root, encoding: 'utf8', timeout: 5000, env: { ...process.env, GIT_LOG: 'git.log' } });
}

test('generated submission script cannot be terminated early by manifest text', {
  skip: !shell || !existsSync(shell) ? 'Set POSIX_SHELL to a POSIX shell on Windows' : false,
}, () => {
  const yamlContent = dumpManifestToYaml(manifest);
  const readme = buildServiceReadme(manifest);
  assert.match(readme, /^README_EOF$/m);
  const root = mkdtempSync(join(tmpdir(), 'builder-heredoc-'));
  try {
    const result = runCli(renderCli(yamlContent), root);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const dir = join(root, 'kite-x402-services', 'services', manifest.name);
    assert.equal(readFileSync(join(dir, 'service.yaml'), 'utf8'), yamlContent + '\n');
    assert.equal(readFileSync(join(dir, 'README.md'), 'utf8'), readme);
    assert.equal(existsSync(join(root, 'injected-marker')), false);
    assert.equal(existsSync(join(root, 'kite-x402-services', 'injected-marker')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('generated submission script chooses a delimiter absent from the supplied YAML', {
  skip: !shell || !existsSync(shell) ? 'Set POSIX_SHELL to a POSIX shell on Windows' : false,
}, () => {
  const yamlContent = 'service: placeholder\nEOF\ntouch yaml-injected-marker';
  const root = mkdtempSync(join(tmpdir(), 'builder-heredoc-yaml-'));
  try {
    const result = runCli(renderCli(yamlContent), root);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const dir = join(root, 'kite-x402-services', 'services', manifest.name);
    assert.equal(readFileSync(join(dir, 'service.yaml'), 'utf8'), yamlContent + '\n');
    assert.equal(existsSync(join(root, 'yaml-injected-marker')), false);
    assert.equal(existsSync(join(root, 'kite-x402-services', 'yaml-injected-marker')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
