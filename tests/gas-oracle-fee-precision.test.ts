import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentGasStationOracle } from '../src/lib/agent-gas-station-oracle.js';

test('large base fees keep exact safe integer max fee quotes', () => {
  const oracle = new AgentGasStationOracle();
  // Too large for binary floating point to round 1.15x/1.5x fees correctly.
  const baseFee = 4_503_599_627_370_499;
  oracle.updateBaseFee('kite-mainnet', baseFee);

  const recommendations = oracle.getRecommendations('kite-mainnet');
  assert.deepEqual(recommendations.map((tier) => tier.maxFeePerGasGwei), [
    baseFee + 1,
    5_179_139_571_476_076,
    5_854_679_515_581_654,
    6_755_399_441_055_759,
  ]);
  assert.ok(recommendations.every((tier) => Number.isSafeInteger(tier.maxFeePerGasGwei)));
});

test('base fees whose maximum tier fee exceeds the safe integer range are rejected', () => {
  const oracle = new AgentGasStationOracle();
  oracle.updateBaseFee('kite-testnet', 5);

  for (const baseFee of [6_004_799_503_160_655, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => oracle.updateBaseFee('kite-testnet', baseFee), /too high/i);
    assert.equal(oracle.getRecommendations('kite-testnet')[0].baseFeeGwei, 5);
  }

  oracle.updateBaseFee('kite-testnet', 6_004_799_503_160_654);
  assert.equal(oracle.getRecommendations('kite-testnet')[3].maxFeePerGasGwei, Number.MAX_SAFE_INTEGER);
});
