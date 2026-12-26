import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ExecutionTimeline, type TraceStepItem } from '../src/components/transactions/ExecutionTimeline.tsx';

const steps: TraceStepItem[] = [
  {
    id: 'call-1',
    type: 'CALL',
    from: '0x1111111111111111111111111111111111111111',
    to: '0x2222222222222222222222222222222222222222',
    gasUsed: 21_000,
    gasLimit: 50_000,
    success: true,
    depth: 0,
  },
  {
    id: 'call-2',
    type: 'STATICCALL',
    from: '0x2222222222222222222222222222222222222222',
    to: '0x3333333333333333333333333333333333333333',
    gasUsed: 1_500,
    gasLimit: 10_000,
    success: false,
    depth: 1,
  },
];

const render = (items: TraceStepItem[]) =>
  renderToStaticMarkup(React.createElement(ExecutionTimeline, { steps: items }));

test('execution trace steps are keyboard-focusable toggle buttons with expanded state', () => {
  const html = render(steps);
  const toggles = html.match(/<div role="button"[^>]*>/g) ?? [];
  assert.equal(toggles.length, 2);
  for (const toggle of toggles) {
    assert.match(toggle, /tabindex="0"/i);
    assert.match(toggle, /aria-expanded="false"/);
  }
  assert.match(html, /CALL/);
  assert.match(html, /STATICCALL/);
  assert.match(html, /21,000 gas \(42%\)/);
});

test('empty execution traces keep their unavailable state without toggle controls', () => {
  const html = render([]);
  assert.match(html, /No internal execution trace available/i);
  assert.doesNotMatch(html, /role="button"/);
});

test('malformed gas values show unavailable instead of NaN or negative percentages', () => {
  const malformed: TraceStepItem[] = [
    { ...steps[0], id: 'negative-used', gasUsed: -21_000 },
    { ...steps[0], id: 'nan-used', gasUsed: Number.NaN },
    { ...steps[0], id: 'nan-limit', gasLimit: Number.NaN },
    { ...steps[0], id: 'infinite-limit', gasLimit: Number.POSITIVE_INFINITY },
  ];
  const html = render(malformed);
  assert.doesNotMatch(html, /NaN|Infinity|-\d+%/);
  assert.equal((html.match(/Gas data unavailable/g) ?? []).length, malformed.length);
});
