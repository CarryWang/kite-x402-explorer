import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { GasSpikeAlertBadge } from '../src/components/analytics/GasSpikeAlertBadge.js';

test('gas spike threshold compares the unrounded surge percentage', () => {
  // 1.246 Gwei vs 1 Gwei is +24.6%, which rounds to 25 but is below a 25% threshold.
  const below = renderToStaticMarkup(React.createElement(GasSpikeAlertBadge, {
    currentGasGwei: 1.246,
    baselineGasGwei: 1,
    anomalyThresholdPercent: 25,
  }));
  assert.match(below, /Gas Normal/);
  assert.doesNotMatch(below, /Gas Surge/);

  const at = renderToStaticMarkup(React.createElement(GasSpikeAlertBadge, {
    currentGasGwei: 1.25,
    baselineGasGwei: 1,
    anomalyThresholdPercent: 25,
  }));
  assert.match(at, /Gas Surge \+25%/);

  // 1.254 Gwei is +25.4%, which rounds to 25 but still meets the 25% threshold.
  const above = renderToStaticMarkup(React.createElement(GasSpikeAlertBadge, {
    currentGasGwei: 1.254,
    baselineGasGwei: 1,
    anomalyThresholdPercent: 25,
  }));
  assert.match(above, /Gas Surge \+25%/);
});
