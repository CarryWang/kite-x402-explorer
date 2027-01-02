import assert from 'node:assert/strict';
import test from 'node:test';
import { AgentPortfolioRebalancer } from '../src/lib/agent-portfolio-rebalancer.js';

const target = {
  tokenSymbol: 'USDC',
  tokenAddress: '0x1111111111111111111111111111111111111111',
  targetWeightBps: 10000,
  minReserveAmount: 0n,
  maxSlippageBps: 100,
};

test('target allocation lookup normalizes whitespace and case like the constructor', () => {
  const rebalancer = new AgentPortfolioRebalancer([target]);
  assert.deepEqual(rebalancer.getTargetAllocation(' usdc '), target);
  assert.deepEqual(rebalancer.getTargetAllocation('USDC'), target);
  assert.equal(rebalancer.getTargetAllocation('  '), undefined);
  assert.equal(rebalancer.getTargetAllocation(undefined as unknown as string), undefined);
});
