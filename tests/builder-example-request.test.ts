import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ManifestBuilderView } from '../src/components/builder/ManifestBuilderView.tsx';
import { ExampleRequestField } from '../src/components/builder/ExampleRequestField.tsx';
import {
  exampleRequestRequired,
  formatExampleRequest,
  parseExampleRequestInput,
} from '../src/lib/example-request.ts';
import { validateServiceManifest } from '../src/services/schema-validator.ts';
import { INITIAL_SERVICES } from '../src/services/sample-services.ts';

const renderBuilder = () =>
  renderToStaticMarkup(React.createElement(ManifestBuilderView, { onTestInPlayground: () => {} }));

test('the builder offers an example_request editor for every endpoint', () => {
  // The registry CI rejects testnet/live endpoints without example_request
  // ("needs example_request once the service is deployed"), and the builder
  // had no way to enter one.
  const html = renderBuilder();
  const editors = html.match(/aria-label="Example request JSON"/g) ?? [];
  const endpoints = html.match(/placeholder="Summary describing what this endpoint returns/g) ?? [];
  assert.ok(endpoints.length > 0);
  assert.equal(editors.length, endpoints.length);
});

test('the editor shows an existing example and marks it required for non-draft services', () => {
  const value = { query: { latitude: '52.52' } };
  const html = renderToStaticMarkup(
    React.createElement(ExampleRequestField, { value, required: true, onChange: () => {} })
  );
  assert.match(html, /required unless status is draft/);
  assert.ok(html.includes('&quot;latitude&quot;: &quot;52.52&quot;'));
  assert.doesNotMatch(html, /registry CI rejects/);

  const missing = renderToStaticMarkup(
    React.createElement(ExampleRequestField, { value: undefined, required: true, onChange: () => {} })
  );
  assert.match(missing, /registry CI rejects a testnet or live service/);

  const draft = renderToStaticMarkup(
    React.createElement(ExampleRequestField, { value: undefined, required: false, onChange: () => {} })
  );
  assert.match(draft, /optional/);
  assert.doesNotMatch(draft, /registry CI rejects/);
});

test('only draft services may omit example_request', () => {
  assert.equal(exampleRequestRequired('draft'), false);
  assert.equal(exampleRequestRequired('testnet'), true);
  assert.equal(exampleRequestRequired('live'), true);
});

test('parseExampleRequestInput accepts the shapes the registry schema allows', () => {
  assert.deepEqual(parseExampleRequestInput(''), { ok: true, value: undefined });
  assert.deepEqual(parseExampleRequestInput('   \n'), { ok: true, value: undefined });
  assert.deepEqual(parseExampleRequestInput('{}'), { ok: true, value: {} });
  const full = { query: { q: 'kite' }, headers: { Accept: 'application/json' }, body: { n: 1 } };
  assert.deepEqual(parseExampleRequestInput(JSON.stringify(full)), { ok: true, value: full });
  assert.deepEqual(parseExampleRequestInput('{"body": "plain text"}'), { ok: true, value: { body: 'plain text' } });
});

test('parseExampleRequestInput rejects what the registry schema rejects', () => {
  for (const [text, error] of [
    ['{"query": ', /Not valid JSON/],
    ['[]', /JSON object/],
    ['"q=kite"', /JSON object/],
    ['null', /JSON object/],
    ['{"params": {}}', /found params/],
    ['{"query": "q=kite"}', /query must be an object/],
    ['{"headers": ["Accept"]}', /headers must be an object/],
  ] as const) {
    const result = parseExampleRequestInput(text);
    assert.equal(result.ok, false, text);
    if (!result.ok) assert.match(result.error, error, text);
  }
});

test('an example entered in the builder passes the manifest schema and round-trips', () => {
  const base = INITIAL_SERVICES[0];
  const parsed = parseExampleRequestInput('{"query": {"latitude": "52.52"}, "headers": {"Accept": "application/json"}}');
  assert.ok(parsed.ok);
  const manifest = {
    ...base,
    status: 'testnet' as const,
    endpoints: [{ ...base.endpoints[0], example_request: parsed.value }],
  };
  assert.equal(validateServiceManifest(manifest).valid, true);
  assert.deepEqual(parseExampleRequestInput(formatExampleRequest(parsed.value)), parsed);
  assert.equal(formatExampleRequest(undefined), '');
});
