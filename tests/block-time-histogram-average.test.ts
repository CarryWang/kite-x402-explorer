import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BlockTimeHistogram } from '../src/components/analytics/BlockTimeHistogram.js';

test('block time average remains finite when finite intervals overflow a plain sum', () => {
  const html = renderToStaticMarkup(React.createElement(BlockTimeHistogram, {
    intervals: [Number.MAX_VALUE, Number.MAX_VALUE],
  }));
  assert.doesNotMatch(html, /Infinity|NaN/);
  assert.ok(html.includes(`${Number.MAX_VALUE.toFixed(2)} s avg`));
});

test('mixed huge and zero intervals keep averages and bin boundaries finite', () => {
  const html = renderToStaticMarkup(React.createElement(BlockTimeHistogram, {
    intervals: [Number.MAX_VALUE, Number.MAX_VALUE, 0],
  }));
  assert.doesNotMatch(html, /Infinity|NaN/);
  assert.match(html, /e\+308 s avg/);
  assert.match(html, /e\+308 s</);
});
