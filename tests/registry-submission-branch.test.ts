import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PRSubmissionModal } from '../src/components/builder/PRSubmissionModal.js';
import { dumpManifestToYaml } from '../src/services/manifest-loader.js';
import type { ServiceManifest } from '../src/types/service.js';

const manifest = (name: string): ServiceManifest => ({
  schema: 1, name, display_name: 'Weather', description: 'Fixture service for branch checks.',
  maintainer: { github: 'fixture' }, status: 'testnet', base_url: 'https://example.com', network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'fixture', url: 'https://example.com' }, categories: ['weather'],
  endpoints: [{ method: 'GET', path: '/v1/now', summary: 'Weather right now', price_usd: '0.002', example_request: { query: { city: 'Paris' } } }],
});

const entities: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };
const decode = (html: string) => html.replace(/&(?:amp|lt|gt|quot|#x27);/g, (value) => entities[value]);

function cliFor(service: ServiceManifest): string {
  const html = renderToStaticMarkup(React.createElement(PRSubmissionModal, {
    isOpen: true, onClose: () => {}, manifest: service, yamlContent: dumpManifestToYaml(service),
  }));
  const cli = [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)].map((m) => decode(m[1])).find((b) => b.includes('cd kite-x402-services'));
  assert.ok(cli, 'the modal renders the command-line workflow');
  return cli;
}

const shell = process.env.POSIX_SHELL || (process.platform === 'win32' ? undefined : '/bin/sh');
const hasGit = spawnSync('git', ['--version']).status === 0;
const skip = !shell || !existsSync(shell) ? 'Set POSIX_SHELL to a POSIX shell on Windows' : !hasGit ? 'git is not installed' : false;

const IDENTITY = ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.com', '-c', 'core.autocrlf=false'];

/**
 * A local "official registry" that lists `weather`, and the author's fork of
 * it, which still has a branch from an earlier submission for `service`.
 * The generated script runs with real git and really pushes to the fork;
 * only `gh` is stubbed (forking clones the local fork, `gh pr create` records
 * its arguments).
 */
function submitAgain(service: ServiceManifest, oldBranch: string) {
  const root = mkdtempSync(join(tmpdir(), 'registry-branch-'));
  const git = (cwd: string, ...args: string[]) => {
    const r = spawnSync('git', [...IDENTITY, ...args], { cwd, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const registry = join(root, 'registry');
  mkdirSync(join(registry, 'services', 'weather'), { recursive: true });
  writeFileSync(join(registry, 'services', 'weather', 'service.yaml'), 'name: weather\n');
  writeFileSync(join(registry, 'services', 'weather', 'README.md'), '# Weather\n');
  git(registry, 'init', '-q', '-b', 'main');
  git(registry, 'add', '.');
  git(registry, 'commit', '-q', '-m', 'registry');

  // The fork keeps the branch of the author's earlier PR, as GitHub does unless it is deleted.
  const fork = join(root, 'fork.git');
  git(root, 'clone', '-q', '--bare', registry, fork);
  const old = join(root, 'old');
  git(root, 'clone', '-q', fork, old);
  git(old, 'checkout', '-q', '-b', oldBranch);
  writeFileSync(join(old, 'earlier.txt'), 'earlier submission\n');
  git(old, 'add', '.');
  git(old, 'commit', '-q', '-m', 'earlier submission');
  git(old, 'push', '-q', 'origin', oldBranch);
  const oldTip = git(fork, 'rev-parse', oldBranch);

  const work = join(root, 'work');
  mkdirSync(work);
  const prArgs = join(root, 'pr-args.txt');
  const script = join(root, 'submit.sh');
  writeFileSync(script, [
    'export GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.com GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.com',
    'gh() {',
    '  if [ "$1 $2" = "repo fork" ]; then command git -c core.autocrlf=false clone -q "$FORK" kite-x402-services && command git -C kite-x402-services remote add upstream "$REGISTRY"; return; fi',
    '  if [ "$1 $2" = "pr create" ]; then printf "%s\\n" "$@" > "$PR_ARGS"; fi',
    '}',
    'git() { command git -c core.autocrlf=false "$@"; }',
    cliFor(service),
  ].join('\n'));
  const result = spawnSync(shell!, [script], {
    cwd: work, encoding: 'utf8', timeout: 20000, env: { ...process.env, REGISTRY: registry, FORK: fork, PR_ARGS: prArgs },
  });
  assert.ifError(result.error);
  const clone = join(work, 'kite-x402-services');
  const head = git(clone, 'rev-parse', 'HEAD');
  const pushed = git(fork, 'for-each-ref', '--format=%(refname:short) %(objectname)', 'refs/heads').split('\n')
    .map((line) => line.split(' ')).filter(([, sha]) => sha === head).map(([name]) => name);
  const pr = existsSync(prArgs) ? readFileSync(prArgs, 'utf8').trim().split('\n') : [];
  return { root, result, git, fork, oldTip, pushed, pr, subject: git(clone, 'log', '-1', '--format=%s') };
}

const arg = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

test('submitting a new service again pushes a fresh branch instead of failing on the old one', { skip }, () => {
  const run = submitAgain(manifest('river'), 'add-service-river');
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.doesNotMatch(run.result.stderr, /rejected|failed to push/);
    assert.equal(run.pushed.length, 1, `the commit reached the fork: ${run.result.stderr}`);
    assert.match(run.pushed[0], /^add-service-river-\d{14}$/);
    assert.equal(run.git(run.fork, 'rev-parse', 'add-service-river'), run.oldTip, 'the earlier branch is left alone');
    assert.equal(run.subject, 'feat(services): add river manifest');
    assert.equal(arg(run.pr, '--head'), run.pushed[0], 'the PR is opened from the branch that was pushed');
    assert.equal(arg(run.pr, '--title'), 'feat(services): add river manifest');
  } finally {
    rmSync(run.root, { recursive: true, force: true });
  }
});

test('a listed service is submitted as an update, on its own branch', { skip }, () => {
  const run = submitAgain(manifest('weather'), 'add-service-weather');
  try {
    assert.equal(run.result.status, 0, run.result.stderr);
    assert.equal(run.pushed.length, 1, `the commit reached the fork: ${run.result.stderr}`);
    assert.match(run.pushed[0], /^update-service-weather-\d{14}$/);
    assert.equal(run.git(run.fork, 'rev-parse', 'add-service-weather'), run.oldTip);
    assert.equal(run.subject, 'feat(services): update weather manifest');
    assert.equal(arg(run.pr, '--head'), run.pushed[0]);
    assert.equal(arg(run.pr, '--title'), 'feat(services): update weather manifest');
  } finally {
    rmSync(run.root, { recursive: true, force: true });
  }
});
