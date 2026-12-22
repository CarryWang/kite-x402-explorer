import assert from 'node:assert/strict';
import test from 'node:test';
import { usdToAtomicUnits } from '../src/lib/price-units.ts';
import { formatTokenUnits } from '../src/lib/token-amount.ts';

test('amount conversions reject decimals outside the ERC-20 uint8 range', () => {
  for (const decimals of [256, 300, 1e9, -1, 1.5, Infinity, NaN]) {
    assert.equal(usdToAtomicUnits('0.001', decimals), null, `usdToAtomicUnits decimals=${String(decimals)}`);
    assert.equal(formatTokenUnits('1', decimals, 'USDC.e'), null, `formatTokenUnits decimals=${String(decimals)}`);
  }
});

test('amount conversions still accept the full uint8 decimal range', () => {
  assert.equal(usdToAtomicUnits('1', 255), '1' + '0'.repeat(255));
  assert.equal(formatTokenUnits('1', 255, 'X'), '0.' + '0'.repeat(254) + '1 X');
  assert.equal(usdToAtomicUnits('0.001', 18), '1000000000000000');
  assert.equal(formatTokenUnits('1000000', 6, 'USDC.e'), '1 USDC.e');
});
