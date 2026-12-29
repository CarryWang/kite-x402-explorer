import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GasSpikeAlertBadge } from '../src/components/analytics/GasSpikeAlertBadge.js';

test('gas badge reports unavailable when the surge ratio overflows', () => {
  const overflow = renderToStaticMarkup(React.createElement(GasSpikeAlertBadge, {
    currentGasGwei: 1,
    baselineGasGwei: Number.MIN_VALUE,
    anomalyThresholdPercent: 25,
  }));
  assert.match(overflow, /Gas data unavailable/);
  assert.doesNotMatch(overflow, /Gas Normal|Gas Surge|Infinity/);
});
