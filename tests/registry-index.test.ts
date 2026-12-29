import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PRSubmissionModal } from '../src/components/builder/PRSubmissionModal.js';
import { buildPullRequestBody, buildServicesIndexRow } from '../src/lib/registry-index.js';
import { dumpManifestToYaml } from '../src/services/manifest-loader.js';
import type { ServiceManifest } from '../src/types/service.js';

const manifest = (name: string, extra: Partial<ServiceManifest> = {}): ServiceManifest => ({
  schema: 1, name, display_name: 'River Levels', description: 'Current water levels\nfor public river gauges.',
  maintainer: { github: 'river-dev' }, status: 'testnet', base_url: 'https://example.com', network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'Gauges', url: 'https://gauges.example.com' }, categories: ['data'],
  endpoints: [
    { method: 'GET', path: '/v1/level', summary: 'Current gauge level', price_usd: '0.001', example_request: { query: { gauge: '42' } } },
    { method: 'POST', path: '/v1/history', summary: 'Levels over a period', price_usd: '0.002', example_request: { body: { gauge: '42' } } },
  ],
  ...extra,
});

// Same layout as services/README.md in gokite-ai/kite-x402-services.
const INDEX = `# Services

One directory per wrapped API.

| Service | Status | Network | Endpoints | Maintainer |
|---|---|---|---|---|
| [open-meteo-weather](open-meteo-weather) | draft | eip155:2366 | \`GET /v1/forecast\` | @lienhage |

Add a row when you add a service.
`;

const entities: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };
const decode = (html: string) => html.replace(/&(?:amp|lt|gt|quot|#x27);/g, (value) => entities[value]);

function render(service: ServiceManifest) {
  const raw = renderToStaticMarkup(React.createElement(PRSubmissionModal, {
    isOpen: true, onClose: () => {}, manifest: service, yamlContent: dumpManifestToYaml(service),
  }));
  const html = decode(raw);
  const blocks = [...raw.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)].map((m) => decode(m[1]));
  const cli = blocks.find((b) => b.includes('cd kite-x402-services'));
  assert.ok(cli, 'the modal renders the command-line workflow');
  return { html, cli, blocks };
}

const shell = process.env.POSIX_SHELL || (process.platform === 'win32' ? undefined : '/bin/sh');
const hasGit = spawnSync('git', ['--version']).status === 0;
const skip = !shell || !existsSync(shell) ? 'Set POSIX_SHELL to a POSIX shell on Windows' : !hasGit ? 'git is not installed' : false;

/**
 * Runs the generated workflow with real git against a local copy of the
 * registry. Only forking, pushing and opening the PR are stubbed.
 */
function runWorkflow(service: ServiceManifest) {
  const root = mkdtempSync(join(tmpdir(), 'registry-index-'));
  const git = (cwd: string, ...args: string[]) => {
    const r = spawnSync('git', ['-c', 'core.autocrlf=false', ...args], { cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  const registry = join(root, 'registry');
  mkdirSync(join(registry, 'services'), { recursive: true });
  writeFileSync(join(registry, 'services', 'README.md'), INDEX);
  git(registry, 'init', '-q', '-b', 'main');
  git(registry, 'add', '.');
  git(registry, '-c', 'user.name=fixture', '-c', 'user.email=fixture@example.com', 'commit', '-q', '-m', 'registry');

  const work = join(root, 'work');
  mkdirSync(work);
  // From a file: on Windows, a script passed with -c loses backslashes on the way to the shell.
  const script = join(root, 'submit.sh');
  writeFileSync(script, [
    'export GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.com GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.com',
    'gh() { if [ "$1 $2" = "repo fork" ]; then command git -c core.autocrlf=false clone -q "$REGISTRY" kite-x402-services && command git -C kite-x402-services remote add upstream "$REGISTRY"; fi; }',
    'git() { if [ "$1" = push ]; then return 0; fi; command git -c core.autocrlf=false "$@"; }',
    render(service).cli,
  ].join('\n'));
  const result = spawnSync(shell!, [script], { cwd: work, encoding: 'utf8', timeout: 20000, env: { ...process.env, REGISTRY: registry } });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  const clone = join(work, 'kite-x402-services');
  return {
    root,
    index: git(clone, 'show', 'HEAD:services/README.md'),
    changed: git(clone, 'show', '--name-only', '--format=', 'HEAD').trim().split('\n').sort(),
  };
}

test('a new service gets its row in services/README.md, as CONTRIBUTING.md asks', { skip }, () => {
  const service = manifest('river-levels');
  const { root, index, changed } = runWorkflow(service);
  try {
    assert.deepEqual(changed, ['services/README.md', 'services/river-levels/README.md', 'services/river-levels/service.yaml']);
    const row = '| [river-levels](river-levels) | testnet | eip155:2368 | `GET /v1/level`, `POST /v1/history` | @river-dev |';
    // Right after the last row of the table; nothing else in the file changes.
    assert.equal(index, INDEX.replace('@lienhage |\n', `@lienhage |\n${row}\n`));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a listed service gets its row brought up to date, not a second row', { skip }, () => {
  // The common update: draft on mainnet moves to testnet with new endpoints.
  // The table showed the old status, network and endpoints.
  const { root, index, changed } = runWorkflow(manifest('open-meteo-weather', { maintainer: { github: 'lienhage' } }));
  try {
    const before = '| [open-meteo-weather](open-meteo-weather) | draft | eip155:2366 | `GET /v1/forecast` | @lienhage |';
    const after = '| [open-meteo-weather](open-meteo-weather) | testnet | eip155:2368 | `GET /v1/level`, `POST /v1/history` | @lienhage |';
    assert.equal(index, INDEX.replace(before, after), 'the row is replaced in place; nothing else in the file changes');
    assert.ok(changed.includes('services/README.md'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a listed service whose row is already current leaves services/README.md alone', { skip }, () => {
  const current = manifest('open-meteo-weather', {
    status: 'draft', network: 'eip155:2366', maintainer: { github: 'lienhage' },
    endpoints: [{ method: 'GET', path: '/v1/forecast', summary: 'Weather forecast for a place', price_usd: '0.001' }],
  });
  const { root, index, changed } = runWorkflow(current);
  try {
    assert.equal(index, INDEX);
    assert.ok(!changed.includes('services/README.md'));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('table characters and quotes in a row cannot break the table or the script', { skip }, () => {
  const service = manifest('odd-paths', { endpoints: [
    { method: 'GET', path: "/v1/a|b/it's", summary: 'Odd path for escaping', price_usd: '0.001', example_request: { query: {} } },
  ] });
  const { root, index } = runWorkflow(service);
  try {
    assert.ok(index.includes("| `GET /v1/a\\|b/it's` | @river-dev |"), index);
    assert.ok(index.includes(buildServicesIndexRow(service)));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the PR body is the registry template with every box left for the author', () => {
  const body = buildPullRequestBody(manifest('river-levels'));
  // Headings and checklist of .github/PULL_REQUEST_TEMPLATE.md in gokite-ai/kite-x402-services.
  assert.deepEqual(body.split('\n').filter((line) => line.startsWith('## ')), ['## What', '## Checklist for a new or changed service', '## Evidence']);
  assert.equal(body.match(/^- \[ \] /gm)?.length, 5);
  assert.doesNotMatch(body, /- \[x\]/i);
  assert.match(body, /Every endpoint has an `example_request` that succeeded against the deployed `base_url`/);
  assert.match(body, /Adds `river-levels` \(testnet, `eip155:2368`\): Current water levels for public river gauges\./);
  assert.match(body, /`GET \/v1\/level` \(\$0\.001\), `POST \/v1\/history` \(\$0\.002\)/);

  const { blocks, html } = render(manifest('river-levels'));
  assert.ok(blocks.includes(body), 'the modal shows this body');
  assert.ok(
    html.includes('<code>services/README.md</code>, add this row for a new service, or put it in place of the existing row of a listed one: <code>| [river-levels](river-levels) |'),
    'the web-editor method names the row, for a new and for a listed service',
  );
});
