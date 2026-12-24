import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PRSubmissionModal } from '../src/components/builder/PRSubmissionModal.js';
import { buildServiceReadme } from '../src/lib/registry-submission.js';
import { dumpManifestToYaml } from '../src/services/manifest-loader.js';
import type { ServiceManifest } from '../src/types/service.js';

const manifest = (name: string): ServiceManifest => ({
  schema: 1, name, display_name: 'Weather', description: 'Fixture service for update checks.',
  maintainer: { github: 'fixture' }, status: 'testnet', base_url: 'https://example.com', network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'fixture', url: 'https://example.com' }, categories: ['weather'],
  endpoints: [{ method: 'GET', path: '/v1/now', summary: 'Weather now', price_usd: '0.002', example_request: { query: { city: 'Paris' } } }],
});

const entities: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };
const decode = (html: string) => html.replace(/&(?:amp|lt|gt|quot|#x27);/g, (value) => entities[value]);

function cliFor(service: ServiceManifest) {
  const html = renderToStaticMarkup(React.createElement(PRSubmissionModal, {
    isOpen: true, onClose: () => {}, manifest: service, yamlContent: dumpManifestToYaml(service),
  }));
  const cli = [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)].map((m) => decode(m[1])).find((b) => b.includes('cd kite-x402-services'));
  assert.ok(cli, 'the modal renders the command-line workflow');
  return { html: decode(html), cli };
}

const shell = process.env.POSIX_SHELL || (process.platform === 'win32' ? undefined : '/bin/sh');
const hasGit = spawnSync('git', ['--version']).status === 0;
const skip = !shell || !existsSync(shell) ? 'Set POSIX_SHELL to a POSIX shell on Windows' : !hasGit ? 'git is not installed' : false;

/**
 * Runs the generated workflow with real git against a local "official
 * registry" that already lists `weather` with a hand-written README.
 * Only the network steps are stubbed: forking clones the local registry,
 * pushing and opening the PR do nothing.
 */
function runAgainstRegistry(service: ServiceManifest) {
  const root = mkdtempSync(join(tmpdir(), 'registry-existing-'));
  const git = (cwd: string, ...args: string[]) => {
    const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const registry = join(root, 'registry');
  mkdirSync(join(registry, 'services', 'weather'), { recursive: true });
  writeFileSync(join(registry, 'services', 'weather', 'service.yaml'), 'name: weather\n');
  writeFileSync(join(registry, 'services', 'weather', 'README.md'), '# Weather\n\nHand-written setup notes and rate limits.\n');
  git(registry, 'init', '-q', '-b', 'main');
  git(registry, '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.com', 'add', '.');
  git(registry, '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.com', 'commit', '-q', '-m', 'registry');

  const work = join(root, 'work');
  mkdirSync(work);
  const { cli } = cliFor(service);
  const result = spawnSync(shell!, ['-c', [
    'export GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.com GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.com',
    'gh() { if [ "$1 $2" = "repo fork" ]; then command git clone -q "$REGISTRY" kite-x402-services && command git -C kite-x402-services remote add upstream "$REGISTRY"; fi; }',
    'git() { if [ "$1" = push ]; then return 0; fi; command git "$@"; }',
    cli,
  ].join('\n')], { cwd: work, encoding: 'utf8', timeout: 20000, env: { ...process.env, REGISTRY: registry } });
  return { root, result, clone: join(work, 'kite-x402-services'), git };
}

test('updating a listed service keeps its README.md', { skip }, () => {
  const { root, result, clone, git } = runAgainstRegistry(manifest('weather'));
  try {
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    const changed = git(clone, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n');
    assert.deepEqual(changed, ['services/weather/service.yaml'], 'the commit changes only the manifest');
    // Compared in git, so a CRLF checkout on Windows does not matter.
    assert.equal(git(clone, 'show', 'HEAD:services/weather/README.md'), '# Weather\n\nHand-written setup notes and rate limits.\n');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a new service still gets the generated README.md', { skip }, () => {
  const service = manifest('new-weather');
  const { root, result, clone, git } = runAgainstRegistry(service);
  try {
    assert.equal(result.status, 0, result.stderr);
    const changed = git(clone, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort();
    assert.deepEqual(changed, ['services/new-weather/README.md', 'services/new-weather/service.yaml']);
    assert.equal(git(clone, 'show', 'HEAD:services/new-weather/README.md'), buildServiceReadme(service));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the web-editor method says to keep the README of a listed service', () => {
  assert.match(cliFor(manifest('weather')).html, /already listed, keep its README\.md instead/);
});
