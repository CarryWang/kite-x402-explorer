import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TransactionMemoFilter } from '../src/components/transactions/TransactionMemoFilter.tsx';

test('memo filter labels name their controls and start in a neutral state', () => {
  const html = renderToStaticMarkup(
    React.createElement(TransactionMemoFilter, { onFilterChange: () => {} }),
  );

  const labels = [...html.matchAll(/<label[^>]*\bfor="([^"]+)"[^>]*>([^<]+)<\/label>/g)];
  assert.deepEqual(labels.map((label) => label[2]), ['Method 4B:', 'Memo / Msg:', 'Status:']);
  for (const [, id] of labels) {
    assert.ok(id, 'each label names an id');
    assert.ok(html.includes(`id="${id}"`), `the control for ${id} exists`);
  }

  const select = html.match(/<select[^>]*>[\s\S]*?<\/select>/)?.[0];
  assert.ok(select, 'the status select is rendered');
  assert.match(select, /<option value="ALL" selected="">All<\/option>/);
  assert.doesNotMatch(html, /Reset Filters/, 'neutral filters hide the reset button');
});
