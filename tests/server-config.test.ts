import assert from 'node:assert/strict';
import test from 'node:test';
import { parseServerConfig } from '../server/config.ts';

const registeredUrls = ['https://service.example/api', 'https://service.example/other'];

test('server config supplies demo defaults and unique registered origins', () => {
  const config = parseServerConfig({}, registeredUrls);
  assert.equal(config.registrySource, 'demo');
  assert.equal(config.registryCommit, undefined);
  assert.deepEqual(config.corsAllowedOrigins, []);
  assert.deepEqual(config.allowedOrigins, [
    'https://service.example',
    'https://facilitator.pieverse.io',
  ]);
});

test('server config accepts a pinned official directory and HTTPS origins', () => {
  const config = parseServerConfig({
    REGISTRY_SOURCE: 'official',
    REGISTRY_COMMIT: 'A'.repeat(40),
    OUTBOUND_ALLOWED_ORIGINS: ' https://api.example:8443,https://service.example ',
  }, registeredUrls);
  assert.equal(config.registrySource, 'official');
  assert.equal(config.registryCommit, 'A'.repeat(40));
  assert.deepEqual(config.allowedOrigins, [
    'https://service.example',
    'https://facilitator.pieverse.io',
    'https://api.example:8443',
  ]);
});

test('server config rejects registered service URLs that are not HTTPS origins', () => {
  for (const url of [
    'http://service.example',
    'ftp://service.example',
    'https://user:pass@service.example',
    'https://service.example?token=secret',
    'https://service.example#section',
    'not a URL',
  ]) {
    assert.throws(() => parseServerConfig({}, [url]), /base_url/);
  }
});

test('server config rejects invalid directory settings at startup', () => {
  for (const source of ['', 'staging', ' official ']) {
    assert.throws(() => parseServerConfig({ REGISTRY_SOURCE: source }), /REGISTRY_SOURCE/);
  }
  for (const commit of ['', 'main', 'g'.repeat(40)]) {
    assert.throws(() => parseServerConfig({ REGISTRY_COMMIT: commit }), /REGISTRY_COMMIT/);
  }
});

test('server config rejects outbound values that are not HTTPS origins', () => {
  for (const origin of [
    'http://api.example',
    'https://user:pass@api.example',
    'https://api.example/path',
    'https://api.example?token=secret',
    'https://api.example#section',
    'https://api.example?',
    'https://api.example#',
    'https://api.example:',
    'https://api.example:/',
    'https://api.example\\path',
    'not a URL',
  ]) {
    assert.throws(
      () => parseServerConfig({ OUTBOUND_ALLOWED_ORIGINS: origin }),
      /OUTBOUND_ALLOWED_ORIGINS/,
      origin,
    );
  }
});

test('official probes require a dedicated allowlist and do not grant generic relay access', () => {
  const env = {
    REGISTRY_SOURCE:'official',
    OUTBOUND_ALLOWED_ORIGINS:'https://relay.example',
  };
  assert.deepEqual(parseServerConfig(env, registeredUrls).officialProbeAllowedOrigins, []);
  const config = parseServerConfig({
    ...env,
    OFFICIAL_PROBE_ALLOWED_ORIGINS:' https://probe.example , https://probe.example:443 ',
  }, registeredUrls);
  assert.deepEqual(config.officialProbeAllowedOrigins, ['https://probe.example']);
  assert.equal(config.allowedOrigins.includes('https://probe.example'), false);
  assert.throws(
    () => parseServerConfig({...env, OFFICIAL_PROBE_ALLOWED_ORIGINS:'https://probe.example/healthz'}),
    /OFFICIAL_PROBE_ALLOWED_ORIGINS/,
  );
});

test('browser CORS uses an independent allowlist of exact HTTPS origins', () => {
  const env = {
    CORS_ALLOWED_ORIGINS: ' https://ui.example:8443,https://dashboard.example,https://dashboard.example:443 ',
  };
  const config = parseServerConfig(env, registeredUrls);
  assert.deepEqual(config.corsAllowedOrigins, ['https://ui.example:8443', 'https://dashboard.example']);
  assert.equal(config.allowedOrigins.includes('https://dashboard.example'), false);
  for (const origin of ['*', 'null', 'http://ui.example', 'https://ui.example/page']) {
    assert.throws(() => parseServerConfig({CORS_ALLOWED_ORIGINS: origin}), /CORS_ALLOWED_ORIGINS/);
  }
});
