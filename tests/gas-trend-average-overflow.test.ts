import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GasTrendWidget } from '../src/components/analytics/GasTrendWidget.js';

const point = (overrides: Record<string, number>) => ({
  blockNumber: 1,
  baseFeeGwei: 1,
  priorityFeeGwei: 0.1,
  latencyMs: 100,
  timestamp: 1,
  ...overrides,
});

test('large finite base fees are averaged without overflowing to Infinity', () => {
  const html = renderToStaticMarkup(React.createElement(GasTrendWidget, {
    dataPoints: [
      point({ blockNumber: 1, baseFeeGwei: Number.MAX_VALUE, priorityFeeGwei: 0 }),
      point({ blockNumber: 2, baseFeeGwei: Number.MAX_VALUE, priorityFeeGwei: 0 }),
    ],
  }));
  assert.match(html, /2 supplied block observations/);
  assert.doesNotMatch(html, /Infinity|NaN/);
});

test('observations with an invalid priority fee are ignored', () => {
  const html = renderToStaticMarkup(React.createElement(GasTrendWidget, {
    dataPoints: [
      point({ blockNumber: 1, baseFeeGwei: 1.5, priorityFeeGwei: 0.1 }),
      point({ blockNumber: 2, baseFeeGwei: 9, priorityFeeGwei: Number.NaN }),
    ],
  }));
  assert.match(html, /1 supplied block observation</);
  assert.match(html, /1\.5000 Gwei/);
  assert.doesNotMatch(html, /9\.0000 Gwei/);
});
