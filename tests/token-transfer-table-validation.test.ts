import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TokenTransferTable, type TokenTransferEvent } from '../src/components/tokens/TokenTransferTable.js';

const render = (transfers: unknown) =>
  renderToStaticMarkup(React.createElement(TokenTransferTable, {
    transfers: transfers as readonly TokenTransferEvent[] | null | undefined,
  }));

test('malformed transfer collections render unavailable instead of crashing', () => {
  for (const transfers of [null, undefined, 'transfers', {}, 42]) {
    const html = render(transfers);
    assert.match(html, /Token transfer data unavailable/, JSON.stringify(transfers));
  }
});

test('malformed transfer entries are ignored while valid observations remain visible', () => {
  const html = render([
    null,
    undefined,
    42,
    { tokenAddress: '0x1', tokenSymbol: 'USDC', from: '0x2', to: '0x3' },
    { tokenAddress: '', tokenSymbol: 'USDC', from: '0x2', to: '0x3', amountFormatted: '1' },
    { tokenAddress: '0x1', tokenSymbol: 'USDC', from: '0x2', to: '0x3', amountFormatted: 10 },
    {
      tokenAddress: '0x2222222222222222222222222222222222222222',
      tokenSymbol: 'pieUSD',
      from: '0x1111111111111111111111111111111111111111',
      to: '0x3333333333333333333333333333333333333333',
      amountFormatted: '0.001 pieUSD',
    },
  ]);
  assert.match(html, /Token Transfers/);
  assert.match(html, /0\.001 pieUSD/);
  assert.doesNotMatch(html, /undefined|NaN|Invalid/);
});

test('a valid transfer entry renders sender, recipient, symbol and amount', () => {
  const html = render([{
    tokenAddress: '0x2222222222222222222222222222222222222222',
    tokenSymbol: 'USDC.e',
    from: '0x1111111111111111111111111111111111111111',
    to: '0x3333333333333333333333333333333333333333',
    amountFormatted: '1.5 USDC.e',
  }]);
  assert.match(html, /1\.5 USDC\.e/);
  assert.match(html, /0x1111111111111111111111111111111111111111/);
  assert.match(html, /0x3333333333333333333333333333333333333333/);
});
