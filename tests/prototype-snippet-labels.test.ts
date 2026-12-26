import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { CodeSnippetGenerator, PrototypeSnippetNotice } from '../src/components/common/CodeSnippetGenerator.js';
import type { ServiceManifest, ServiceEndpoint } from '../src/types/service.js';

const service: ServiceManifest = {
  schema: 1, name: 'prototype-label-test', display_name: 'Prototype label test', description: 'Fixture',
  maintainer: { github: 'fixture', contact: 'fixture@example.com' },
  status: 'testnet', base_url: 'https://example.com', network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'fixture', url: 'https://example.com' }, categories: ['other'],
  endpoints: [],
};

const endpoint: ServiceEndpoint = {
  method: 'GET', path: '/v1/search', summary: 'Fixture', price_usd: '0.001',
};

test('prototype-only snippet tabs are visibly labeled and explain the limitation', () => {
  const html = renderToStaticMarkup(React.createElement(CodeSnippetGenerator, { service, endpoint }));

  assert.match(html, /Swarm DAG \(local prototype\)/);
  assert.match(html, /State Channel \(local prototype\)/);

  // The tooltip names both the prototype status and the non-installable
  // stream-channel-router import that previously made the tab look like a
  // published SDK example.
  assert.match(html, /not a published Kite SDK/);
  assert.match(html, /Explorer&#x27;s own stream-channel-router/);
});

test('the selected prototype tab shows an announced limitation notice', () => {
  const swarm = renderToStaticMarkup(React.createElement(PrototypeSnippetNotice, { tab: 'swarm' }));
  assert.match(swarm, /aria-live="polite"/);
  assert.match(swarm, /aria-atomic="true"/);
  assert.match(swarm, /role="note"/);
  assert.match(swarm, /Local prototype example only/);
  assert.match(swarm, /illustrative, not a published Kite SDK or service schema/);

  const channel = renderToStaticMarkup(React.createElement(PrototypeSnippetNotice, { tab: 'channel' }));
  assert.match(channel, /aria-live="polite"/);
  assert.match(channel, /role="note"/);
  assert.match(channel, /stream-channel-router is Explorer-local source/);
  assert.match(channel, /not an installable package or published Kite SDK/);

  // The live region stays mounted for non-prototype tabs, with no visible note.
  const control = renderToStaticMarkup(React.createElement(PrototypeSnippetNotice, { tab: 'curl' }));
  assert.match(control, /aria-live="polite"/);
  assert.doesNotMatch(control, /role="note"/);
});
