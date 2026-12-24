import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
import { AgentPortfolioRebalancer } from '../src/lib/agent-portfolio-rebalancer.js';

const allocation = {
  tokenSymbol: 'A',
  tokenAddress: A,
  targetWeightBps: 10000,
  minReserveAmount: 0n,
  maxSlippageBps: 100,
};

function evaluateWithDecimals(decimals: number) {
  return new AgentPortfolioRebalancer([allocation]).evaluate(A, [{
    tokenSymbol: 'A',
    tokenAddress: A,
    balance: 100n,
    priceUsdAtomic: 1_000_000n,
    decimals,
  }]);
}

test('invalid ERC-20 decimal metadata is rejected before building a BigInt exponent', () => {
  for (const decimals of [256, 300, -1, 0.5, NaN, Infinity]) {
    assert.throws(() => evaluateWithDecimals(decimals), /Invalid balance, price, or decimals/);
  }
});

test('valid uint8 decimal metadata including both endpoints remains supported', () => {
  for (const decimals of [0, 6, 18, 255]) {
    assert.doesNotThrow(() => evaluateWithDecimals(decimals));
  }
});
