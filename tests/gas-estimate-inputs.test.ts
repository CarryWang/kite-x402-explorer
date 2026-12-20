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
test('unknown gas speed tiers are rejected instead of being priced as STANDARD', () => {
  const oracle = new AgentGasStationOracle();
  for (const speed of ['TURBO', 'standard', '']) {
    assert.throws(
      () => oracle.estimateSettlementCost(
        'kite-testnet',
        65_000n,
        speed as Parameters<AgentGasStationOracle['estimateSettlementCost']>[2],
      ),
      /speed/i,
    );
  }
  for (const speed of ['SLOW', 'STANDARD', 'FAST', 'INSTANT'] as const) {
    assert.equal(oracle.estimateSettlementCost('kite-testnet', 65_000n, speed).speed, speed);
  }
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
