import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PriorityFeeAdvisor } from '../src/components/gas/PriorityFeeAdvisor.js';

test('fee tier buttons contain only phrasing markup', () => {
  const html = renderToStaticMarkup(React.createElement(PriorityFeeAdvisor, {
    observation: { baseFeeGwei: 1, priorityFeeSamplesGwei: [0.1, 0.2, 0.3] },
  }));
  const buttons = [...html.matchAll(/<button\b[\s\S]*?<\/button>/g)].map((match) => match[0]);
  assert.equal(buttons.length, 3);
  for (const button of buttons) {
    assert.doesNotMatch(button, /<(?:p|div|section|ul|ol)\b/);
    assert.match(button, /aria-pressed=/);
  }
  assert.match(html, /<span style="display:block">Max fee:/);
});
