import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
import { AgentPortfolioRebalancer } from '../src/lib/agent-portfolio-rebalancer.js';
const allocation = (tokenSymbol: string, targetWeightBps: number) => ({
  tokenSymbol,
  tokenAddress: A,
  targetWeightBps,
  minReserveAmount: 0n,
  maxSlippageBps: 100,
});
const balances = [
  {
    tokenSymbol: 'A',
    tokenAddress: A,
    balance: 100n,
    priceUsdAtomic: 1_000_000n,
    decimals: 0,
  },
];

test('unrepresentable weights and unusable deviation thresholds fail at installation', () => {
  assert.throws(
    () =>
      new AgentPortfolioRebalancer([
        allocation('A', 5000.5),
        allocation('B', 4999.5),
      ])
  );
  for (const threshold of [NaN, Infinity, -1])
    assert.throws(
      () => new AgentPortfolioRebalancer([allocation('A', 10000)], threshold)
    );
});
test('a balanced portfolio remains HOLD with a valid zero deviation threshold', () => {
  const result = new AgentPortfolioRebalancer(
    [allocation('A', 10000)],
    0
  ).evaluate(A, balances);
  assert.equal(result.needsRebalancing, false);
  assert.equal(result.instructions[0].action, 'HOLD');
  assert.equal(result.instructions[0].amountAtomic, 0n);
});
test('finite fractional deviation thresholds remain compatible', () => {
  assert.equal(
    new AgentPortfolioRebalancer([allocation('A', 10000)], 0.5).evaluate(
      A,
      balances
    ).needsRebalancing,
    false
  );
});
