import test from 'node:test';
import assert from 'node:assert/strict';

const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;

import { AgentPortfolioRebalancer } from '../src/lib/agent-portfolio-rebalancer.js';

const allocation = (
  tokenSymbol: string,
  tokenAddress: `0x${string}`,
  targetWeightBps: number,
  minReserveAmount: bigint = 0n
) => ({
  tokenSymbol,
  tokenAddress,
  targetWeightBps,
  minReserveAmount,
  maxSlippageBps: 100,
});

test('minimum reserves must be non-negative bigint values', () => {
  for (const minReserveAmount of [-1n, 0 as unknown as bigint, 1.5 as unknown as bigint]) {
    assert.throws(
      () => new AgentPortfolioRebalancer([allocation('A', A, 10000, minReserveAmount)]),
      /Minimum reserve must be a non-negative bigint/
    );
  }
  assert.doesNotThrow(() => new AgentPortfolioRebalancer([allocation('A', A, 10000, 0n)]));
});

test('drift protected by the reserve keeps HOLD and does not report rebalancing', () => {
  const rebalancer = new AgentPortfolioRebalancer(
    [allocation('A', A, 5000, 100n), allocation('B', B, 5000, 0n)],
    200
  );
  const result = rebalancer.evaluate('agent', [
    {
      tokenSymbol: 'A',
      tokenAddress: A,
      balance: 100n,
      priceUsdAtomic: 1_000_000n,
      decimals: 0,
    },
    {
      tokenSymbol: 'B',
      tokenAddress: B,
      balance: 0n,
      priceUsdAtomic: 100_000_000n,
      decimals: 0,
    },
  ]);

  assert.equal(result.needsRebalancing, false);
  assert.deepEqual(result.instructions.map((instruction) => instruction.action), ['HOLD', 'HOLD']);
  assert.equal(result.instructions.every((instruction) => instruction.amountAtomic === 0n), true);
});

test('an overweight asset sells only balance above its reserve', () => {
  const rebalancer = new AgentPortfolioRebalancer(
    [allocation('A', A, 5000, 60n), allocation('B', B, 5000, 0n)],
    200
  );
  const result = rebalancer.evaluate('agent', [
    {
      tokenSymbol: 'A',
      tokenAddress: A,
      balance: 100n,
      priceUsdAtomic: 1_000_000n,
      decimals: 0,
    },
    {
      tokenSymbol: 'B',
      tokenAddress: B,
      balance: 0n,
      priceUsdAtomic: 1_000_000n,
      decimals: 0,
    },
  ]);

  assert.equal(result.needsRebalancing, true);
  const sell = result.instructions.find((instruction) => instruction.tokenSymbol === 'A');
  assert.equal(sell?.action, 'SELL');
  assert.equal(sell?.amountAtomic, 40n);
});
