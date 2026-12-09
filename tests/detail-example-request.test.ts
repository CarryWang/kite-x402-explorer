import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ServiceDetailModal } from '../src/components/directory/ServiceDetailModal.tsx';
import { formatExampleValue } from '../src/components/directory/ExampleRequestDetails.tsx';
import { INITIAL_SERVICES } from '../src/services/sample-services.ts';
import { validateServiceManifest } from '../src/services/schema-validator.ts';
import type { ServiceEndpoint, ServiceManifest } from '../src/types/service.ts';

const withExample = (example_request: ServiceEndpoint['example_request']): ServiceManifest => {
  const base = INITIAL_SERVICES[0];
  return { ...base, endpoints: [{ ...base.endpoints[0], method: 'POST', example_request }] };
};

const renderDetail = (service: ServiceManifest) =>
  renderToStaticMarkup(
    React.createElement(ServiceDetailModal, { service, onClose: () => {}, onOpenPlayground: () => {} })
  );

test('the detail view lists the headers of the example request', () => {
  // example_request is "a request known to succeed". Its headers were never
  // shown, so a buyer copying the documented request left them out.
  const service = withExample({
    query: { units: 'metric' },
    headers: { 'X-Units-System': 'si', Accept: 'application/geo+json' },
    body: { city: 'Berlin' },
  });
  assert.equal(validateServiceManifest(service).valid, true);
  const html = renderDetail(service);
  assert.match(html, /REQUEST HEADERS/);
  assert.match(html, /X-Units-System/);
  assert.match(html, />si</);
  assert.match(html, /application\/geo\+json/);
  // Query and body are still shown.
  assert.match(html, /QUERY PARAMETERS/);
  assert.match(html, /metric/);
  assert.match(html, /&quot;city&quot;: &quot;Berlin&quot;/);
});

test('a header-less example shows no empty headers table', () => {
  const html = renderDetail(withExample({ query: { q: 'kite' } }));
  assert.doesNotMatch(html, /REQUEST HEADERS/);
  assert.match(html, /QUERY PARAMETERS/);
  assert.doesNotMatch(renderDetail(withExample(undefined)), /QUERY PARAMETERS|REQUEST HEADERS|REQUEST BODY/);
});

test('a body that is a falsy JSON value is still shown', () => {
  for (const [body, text] of [[false, 'false'], [0, '0'], ['', '&quot;&quot;'], [null, 'null']] as const) {
    const service = withExample({ body });
    assert.equal(validateServiceManifest(service).valid, true, String(body));
    const html = renderDetail(service);
    assert.match(html, /REQUEST BODY \(JSON\)/, String(body));
    assert.ok(html.includes(`>${text}</pre>`), String(body));
  }
});

test('example values are shown as written, objects as JSON', () => {
  assert.equal(formatExampleValue('52.52'), '52.52');
  assert.equal(formatExampleValue(10), '10');
  assert.equal(formatExampleValue({ lat: 1 }), '{"lat":1}');
  assert.equal(formatExampleValue(['a', 'b']), '["a","b"]');
});
