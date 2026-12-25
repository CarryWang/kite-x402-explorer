import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProtocolVisualizer } from '../src/components/playground/ProtocolVisualizer.tsx';
import { KITE_TESTNET } from '../src/types/kite.ts';

function renderResponse(responseStatus: number | null, totalMs?: number) {
  return renderToStaticMarkup(React.createElement(ProtocolVisualizer, {
    step: responseStatus === null ? 1 : 2,
    challengePayload: null,
    responseStatus,
    txHash: '',
    network: KITE_TESTNET.network,
    latencyBreakdown: totalMs === undefined ? undefined : { totalMs },
  }));
}

test('the pending response phase does not claim an upstream 200', () => {
  const html = renderResponse(null);
  assert.match(html, /HTTP Response/);
  assert.match(html, /Pending result/);
  assert.doesNotMatch(html, /200 OK/);
});

test('the response phase shows successful non-200 responses and zero-millisecond timings', () => {
  const html = renderResponse(204, 0);
  assert.match(html, /color:var\(--accent-emerald\)">Status 204 \(0ms\)/);
  // HTTP 成功本身不代表链上结算。
  assert.doesNotMatch(html, /Settled on-chain/);
});

test('the response phase shows a failure code without a success heading', () => {
  const html = renderResponse(502, 16);
  assert.match(html, /color:var\(--accent-rose\)">Status 502 \(16ms\)/);
  assert.doesNotMatch(html, /200 OK/);
});
