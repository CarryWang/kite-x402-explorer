import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PRSubmissionModal } from '../src/components/builder/PRSubmissionModal.js';
import { dumpManifestToYaml } from '../src/services/manifest-loader.js';
import type { ServiceEndpoint, ServiceManifest } from '../src/types/service.js';

// Shaped like the registry's own example, services/open-meteo-weather/service.yaml.
const endpoint = (i: number): ServiceEndpoint => ({
  method: 'GET',
  path: `/v1/forecast-${i}`,
  summary: `Weather forecast ${i} for a coordinate; proxies Open-Meteo /v1/forecast.`,
  price_usd: '0.001',
  example_request: { query: { latitude: 52.52, longitude: 13.41, current: 'temperature_2m,wind_speed_10m', hourly: 'temperature_2m', forecast_days: 1 } },
  pitfalls: [
    'latitude and longitude are required; Open-Meteo returns 400 without both',
    'unknown variable names in current/hourly/daily return 400 (see https://open-meteo.com/en/docs)',
  ],
});

const manifest = (endpoints: number): ServiceManifest => ({
  schema: 1, name: 'open-meteo-weather', display_name: 'Open-Meteo Weather',
  description: 'Current conditions plus hourly and daily forecasts for any latitude/longitude, from the free Open-Meteo API.',
  maintainer: { github: 'fixture' }, status: 'testnet', base_url: 'https://weather.example.com', network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'Open-Meteo', url: 'https://open-meteo.com' }, categories: ['weather', 'data'],
  endpoints: Array.from({ length: endpoints }, (_, i) => endpoint(i + 1)),
});

const entities: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#x27;': "'" };
const decode = (html: string) => html.replace(/&(?:amp|lt|gt|quot|#x27);/g, (value) => entities[value]);

function render(service: ServiceManifest) {
  const yamlContent = dumpManifestToYaml(service);
  const html = renderToStaticMarkup(React.createElement(PRSubmissionModal, { isOpen: true, onClose: () => {}, manifest: service, yamlContent }));
  const links = [...html.matchAll(/href="([^"]*)"/g)].map((m) => decode(m[1])).filter((href) => href.includes('/kite-x402-services/new/'));
  assert.equal(links.length, 1, 'the modal has one GitHub editor link');
  return { yamlContent, link: links[0], text: decode(html) };
}

// Measured on github.com: longer links get 414 URI Too Long (above about 8,200
// characters) or, signed out, a 500 (from about 6,900 characters of encoded YAML).
const GITHUB_URL_LIMIT = 6000;

test('a short manifest opens the GitHub editor with the YAML filled in', () => {
  const { yamlContent, link, text } = render(manifest(1));
  const url = new URL(link);
  assert.equal(url.searchParams.get('filename'), 'services/open-meteo-weather/service.yaml');
  assert.equal(url.searchParams.get('value'), yamlContent);
  assert.ok(link.length <= GITHUB_URL_LIMIT);
  assert.doesNotMatch(text, /too long for a GitHub link/);
});

for (const count of [8, 12, 50]) test(`a manifest too long for a URL (${count} endpoints) still opens the editor, and the YAML can be copied`, () => {
  // 8 endpoints made a 7,482-character link: a 500 from GitHub. 12 made 10,868: a 414.
  const service = manifest(count);
  const { yamlContent, link, text } = render(service);
  // With the YAML in it, the link would be past what GitHub accepts.
  assert.ok(encodeURIComponent(yamlContent).length > GITHUB_URL_LIMIT, 'the fixture is long enough to matter');

  assert.ok(link.length <= GITHUB_URL_LIMIT, `the link is ${link.length} characters; GitHub fails such links with 414 or 500`);
  const url = new URL(link);
  assert.equal(url.searchParams.get('filename'), 'services/open-meteo-weather/service.yaml');
  assert.equal(url.searchParams.get('value'), null);
  assert.match(text, /too long for a GitHub link/);
  assert.match(text, /Copy service\.yaml/);
});
