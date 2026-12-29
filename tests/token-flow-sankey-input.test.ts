import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TokenFlowSankeyMini, type FlowNode } from '../src/components/analytics/TokenFlowSankeyMini.js';

const render = (flows: unknown) =>
  renderToStaticMarkup(React.createElement(TokenFlowSankeyMini, {
    flows: flows as readonly FlowNode[] | null | undefined,
  }));

test('malformed flow collections render the empty state instead of crashing', () => {
  for (const flows of [null, undefined, 'flows', {}, 42]) {
    const html = render(flows);
    assert.match(html, /No flow observations/, JSON.stringify(flows));
    assert.doesNotMatch(html, /NaN|Infinity/);
  }
});

test('malformed flow entries are ignored while valid observations remain visible', () => {
  const html = render([
    null,
    undefined,
    42,
    { label: 7, volumePercent: 50 },
    { label: '', volumePercent: 50 },
    { label: 'Numeric string', volumePercent: '50' },
    { label: 'Overflow', volumePercent: 101 },
    { label: 'Negative', volumePercent: -1 },
    { label: 'Observed fees', volumePercent: 42 },
  ]);
  assert.match(html, /Observed fees/);
  assert.match(html, /42%/);
  assert.doesNotMatch(html, /Numeric string|Overflow|Negative|NaN|Infinity/);
});

test('valid flow observations keep their label and bar width', () => {
  const html = render([{ label: 'Settlement escrow', volumePercent: 25 }]);
  assert.match(html, /Settlement escrow/);
  assert.match(html, /25%/);
  assert.match(html, /width:25%/);
});
