import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ManifestBuilderView } from '../src/components/builder/ManifestBuilderView.tsx';
import { BaseUrlField } from '../src/components/builder/BaseUrlField.tsx';
import { baseUrlProblem, baseUrlRequired, withBaseUrl } from '../src/lib/base-url.ts';
import { validateServiceManifest } from '../src/services/schema-validator.ts';
import { INITIAL_SERVICES } from '../src/services/sample-services.ts';
import type { ServiceManifest } from '../src/types/service.ts';

test('the builder has a base_url input showing the template value', () => {
  // The registry schema requires base_url for testnet and live services, and
  // the builder had no field for it: a service started from the custom
  // template could never be switched to testnet or live and still validate.
  const html = renderToStaticMarkup(React.createElement(ManifestBuilderView, { onTestInPlayground: () => {} }));
  assert.match(html, /aria-label="Service base URL"[^>]*value="https:\/\/reasoning\.sandbox\.gokite\.ai"/);
});

test('a draft without base_url becomes a valid testnet manifest once the field is filled', () => {
  const { base_url: _omit, ...draft } = { ...INITIAL_SERVICES[0], status: 'draft' as const, network: 'eip155:2368' as const };
  const testnet: ServiceManifest = { ...draft, status: 'testnet' };
  assert.equal(validateServiceManifest(draft).valid, true);
  assert.equal(validateServiceManifest(testnet).valid, false);
  assert.equal(validateServiceManifest(withBaseUrl(testnet, 'https://weather.example.com')).valid, true);
});

test('clearing the field removes base_url instead of writing an empty string', () => {
  const cleared = withBaseUrl({ ...INITIAL_SERVICES[0], status: 'draft' }, '');
  assert.equal('base_url' in cleared, false);
  assert.equal(validateServiceManifest(cleared).valid, true);
});

test('only draft services may omit base_url', () => {
  assert.equal(baseUrlRequired('draft'), false);
  assert.equal(baseUrlRequired('testnet'), true);
  assert.equal(baseUrlRequired('live'), true);
});

test('baseUrlProblem follows the registry pattern', () => {
  assert.equal(baseUrlProblem(''), null);
  assert.equal(baseUrlProblem('https://api.example.com'), null);
  assert.equal(baseUrlProblem('https://api.example.com:8443'), null);
  for (const bad of ['http://api.example.com', 'https://api.example.com/', 'https://api.example.com/v1', 'api.example.com', 'https://api example.com']) {
    assert.match(baseUrlProblem(bad) ?? '', /https origin only/, bad);
    assert.equal(validateServiceManifest({ ...INITIAL_SERVICES[0], base_url: bad }).valid, false, bad);
  }
});

test('the field marks a missing base_url only when it is required', () => {
  const missing = renderToStaticMarkup(React.createElement(BaseUrlField, { value: undefined, required: true, onChange: () => {} }));
  assert.match(missing, /required unless status is draft/);
  assert.match(missing, /registry rejects a testnet or live service/);
  const draft = renderToStaticMarkup(React.createElement(BaseUrlField, { value: undefined, required: false, onChange: () => {} }));
  assert.match(draft, /optional for drafts/);
  assert.doesNotMatch(draft, /registry rejects/);
  const bad = renderToStaticMarkup(React.createElement(BaseUrlField, { value: 'https://x.example.com/v1', required: true, onChange: () => {} }));
  assert.match(bad, /role="alert"/);
});

test('base URL must resolve to an HTTPS origin without extra URL components', () => {
  for (const suffix of ['?preview', '#section', '?', '#', ':65536', ':invalid', '\\path']) {
    assert.match(baseUrlProblem('https://api.example.com' + suffix) ?? '', /https origin only/, suffix);
  }
  assert.ok(baseUrlProblem('https://user@api.example.com'));
  assert.equal(baseUrlProblem('https://[::1]:8443'), null);
});
