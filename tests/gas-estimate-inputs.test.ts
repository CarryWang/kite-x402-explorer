import test from 'node:test';
import assert from 'node:assert/strict';
import { AgentGasStationOracle } from '../src/lib/agent-gas-station-oracle.js';
test('invalid gas or token prices cannot be published as settlement cost quotes', () => {
  const oracle = new AgentGasStationOracle();
  assert.throws(() => oracle.estimateSettlementCost('kite-testnet', -1n));
  for (const price of [NaN, Infinity, -1])
    assert.throws(() =>
      oracle.estimateSettlementCost('kite-testnet', 65000n, 'STANDARD', price)
    );
  assert.throws(() =>
    oracle.estimateSettlementCost(
      'kite-testnet',
      10n ** 40n,
      'STANDARD',
      Number.MAX_VALUE
    )
  );
});
test('normal and explicitly zero-valued estimates remain finite', () => {
  const oracle = new AgentGasStationOracle();
  assert.match(
    oracle.estimateSettlementCost('kite-testnet').estimatedCostUsd,
    /^\$\d+\.\d+$/
  );
  assert.equal(
    oracle.estimateSettlementCost('kite-testnet', 0n).estimatedCostEth,
    '0.00000000'
  );
  assert.equal(
    oracle.estimateSettlementCost('kite-testnet', 65000n, 'STANDARD', 0)
      .estimatedCostUsd,
    '$0.000000'
  );
});
