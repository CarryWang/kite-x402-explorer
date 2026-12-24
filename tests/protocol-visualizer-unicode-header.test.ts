import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ProtocolVisualizer } from '../src/components/playground/ProtocolVisualizer.tsx';
import { encodeBase64Utf8 } from '../src/lib/base64.ts';
import { KITE_TESTNET } from '../src/types/kite.ts';

function decodeBase64Utf8(value: string): string {
  const binary = atob(value);
  return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

test('encoding a UTF-8 header preserves non-Latin1 characters', () => {
  const json = JSON.stringify({ note: '中文 challenge', symbol: '€' });
  assert.equal(decodeBase64Utf8(encodeBase64Utf8(json)), json);
});

test('the protocol visualizer renders a 402 challenge containing Unicode text', () => {
  const challengePayload = {
    x402Version: 2,
    accepts: [{
      scheme: 'exact',
      network: KITE_TESTNET.network,
      asset: KITE_TESTNET.assetAddress,
      amount: '1000000000000000',
      payTo: '0x2222222222222222222222222222222222222222',
      maxTimeoutSeconds: 60,
      extra: { name: 'pieUSD', version: '1', description: '服务描述 — café' },
    }],
  };

  const html = renderToStaticMarkup(React.createElement(ProtocolVisualizer, {
    step: 2,
    challengePayload,
    rawSignaturePayload: '',
    responseStatus: 402,
    txHash: '',
    network: KITE_TESTNET.network,
  }));

  assert.match(html, /Protocol Audit Trail/);
  assert.match(html, /402 Captured/);
});
