import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimateCalls } from '../src/lib/call-estimate.js';

test('exact directory totals at both chain precisions', () => {
  for (const decimals of [6, 18]) {
    assert.equal(estimateCalls('0.001', decimals, '1000').usd, '1');
    assert.equal(estimateCalls('0.000001', decimals, '100000000').usd, '100');
    assert.equal(estimateCalls('0', decimals, '1').usd, '0');
    assert.equal(estimateCalls('9007199254740993.000001', decimals, '3').usd, '27021597764222979.000003');
  }
  assert.equal(estimateCalls('0.000000000000000001', 18, '100000000').usd, '0.0000000001');
  assert.ok(estimateCalls('0.0000001', 6, '1').error);
});
test('reject malformed counts and prices', () => {
  for (const n of ['', '0', '01', '-1', '1.2', '1e3', ' 3', '100000001', '1,000']) {
    assert.ok(estimateCalls('1', 6, n).error);
  }
  assert.ok(estimateCalls('NaN', 6, '1').error);
});
