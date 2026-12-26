import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AgentPortfolioRebalancer,
  type TokenAllocation,
} from '../src/lib/agent-portfolio-rebalancer.js';

const ADDR_A = `0x${'11'.repeat(20)}` as const;
const ADDR_B = `0x${'22'.repeat(20)}` as const;
const ADDR_UNMANAGED = `0x${'99'.repeat(20)}` as const;

const twoAssetPolicy: TokenAllocation[] = [
  {
    tokenSymbol: 'USDC',
    tokenAddress: ADDR_A,
    targetWeightBps: 5000,
    minReserveAmount: 0n,
    maxSlippageBps: 50,
  },
  {
    tokenSymbol: 'KITE',
    tokenAddress: ADDR_B,
    targetWeightBps: 5000,
    minReserveAmount: 0n,
    maxSlippageBps: 50,
  },
];

test('sub-threshold 199.5 bps drift stays HOLD symmetrically instead of floor-truncating underweight into BUY', () => {
  const rebalancer = new AgentPortfolioRebalancer(twoAssetPolicy, 200);
  // Total = $10,000.00: USDC = $5,199.50 (5199.5 bps, +199.5 bps), KITE = $4,800.50 (4800.5 bps, -199.5 bps)
  const result = rebalancer.evaluate('0xAgent', [
    { tokenSymbol: 'USDC', tokenAddress: ADDR_A, balance: 5_199_500_000n, priceUsdAtomic: 1_000_000n, decimals: 6 },
    { tokenSymbol: 'KITE', tokenAddress: ADDR_B, balance: 4_800_500_000n, priceUsdAtomic: 1_000_000n, decimals: 6 },
  ]);

  assert.equal(result.needsRebalancing, false);
  assert.deepEqual(
    result.instructions.map((i) => i.action),
    ['HOLD', 'HOLD'],
  );
});

test('fractional bps threshold triggers symmetric SELL and BUY when drift is 0.8 bps >= 0.5 bps', () => {
  const rebalancer = new AgentPortfolioRebalancer(twoAssetPolicy, 0.5);
  // Total = $1,000,000: USDC = $500,080 (5000.8 bps, +0.8 bps), KITE = $499,920 (4999.2 bps, -0.8 bps)
  const result = rebalancer.evaluate('0xAgent', [
    { tokenSymbol: 'USDC', tokenAddress: ADDR_A, balance: 500_080_000_000n, priceUsdAtomic: 1_000_000n, decimals: 6 },
    { tokenSymbol: 'KITE', tokenAddress: ADDR_B, balance: 499_920_000_000n, priceUsdAtomic: 1_000_000n, decimals: 6 },
  ]);

  assert.equal(result.needsRebalancing, true);
  const sellUsdc = result.instructions.find((i) => i.tokenSymbol === 'USDC');
  const buyKite = result.instructions.find((i) => i.tokenSymbol === 'KITE');
  assert.equal(sellUsdc?.action, 'SELL');
  assert.equal(sellUsdc?.amountAtomic, 80_000_000n);
  assert.equal(buyKite?.action, 'BUY');
  assert.equal(buyKite?.amountAtomic, 80_000_000n);
});

test('unmanaged assets above threshold emit SELL liquidation instructions to fund target BUYs', () => {
  const rebalancer = new AgentPortfolioRebalancer(twoAssetPolicy, 200);
  // USDC $5,000 + KITE $5,000 + unmanaged AIRDROP $10,000 = $20,000 total
  const result = rebalancer.evaluate('0xAgent', [
    { tokenSymbol: 'USDC', tokenAddress: ADDR_A, balance: 5_000_000_000n, priceUsdAtomic: 1_000_000n, decimals: 6 },
    { tokenSymbol: 'KITE', tokenAddress: ADDR_B, balance: 5_000_000_000n, priceUsdAtomic: 1_000_000n, decimals: 6 },
    {
      tokenSymbol: 'AIRDROP',
      tokenAddress: ADDR_UNMANAGED,
      balance: 10_000_000_000n,
      priceUsdAtomic: 1_000_000n,
      decimals: 6,
    },
  ]);

  assert.equal(result.needsRebalancing, true);
  const liquidate = result.instructions.find((i) => i.tokenSymbol === 'AIRDROP');
  assert.equal(liquidate?.action, 'SELL');
  assert.equal(liquidate?.amountAtomic, 10_000_000_000n);
  assert.equal(liquidate?.approxUsdValue, 10_000_000_000n);

  const buyUsdc = result.instructions.find((i) => i.tokenSymbol === 'USDC');
  const buyKite = result.instructions.find((i) => i.tokenSymbol === 'KITE');
  assert.equal(buyUsdc?.action, 'BUY');
  assert.equal(buyUsdc?.approxUsdValue, 5_000_000_000n);
  assert.equal(buyKite?.action, 'BUY');
  assert.equal(buyKite?.approxUsdValue, 5_000_000_000n);
});

test('BUY approxUsdValue reflects actual indivisible token units and invalid slippage/symbols are rejected', () => {
  const rebalancer = new AgentPortfolioRebalancer(twoAssetPolicy, 100);
  // Total = $398: USDC = $398, KITE = $0 (0 decimals, $100 per whole token -> target $199 buys 1 token = $100)
  const result = rebalancer.evaluate('0xAgent', [
    { tokenSymbol: 'USDC', tokenAddress: ADDR_A, balance: 398_000_000n, priceUsdAtomic: 1_000_000n, decimals: 6 },
    { tokenSymbol: 'KITE', tokenAddress: ADDR_B, balance: 0n, priceUsdAtomic: 100_000_000n, decimals: 0 },
  ]);

  const buyKite = result.instructions.find((i) => i.tokenSymbol === 'KITE');
  assert.equal(buyKite?.action, 'BUY');
  assert.equal(buyKite?.amountAtomic, 1n);
  assert.equal(buyKite?.approxUsdValue, 100_000_000n);

  for (const maxSlippageBps of [-1, 10001, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(
      () => new AgentPortfolioRebalancer([{ ...twoAssetPolicy[0], targetWeightBps: 10000, maxSlippageBps }]),
      /Max slippage/,
    );
  }
  assert.throws(
    () => new AgentPortfolioRebalancer([{ ...twoAssetPolicy[0], tokenSymbol: '   ', targetWeightBps: 10000 }]),
    /Token symbol/,
  );
  assert.throws(() => new AgentPortfolioRebalancer(twoAssetPolicy, 10001), /Rebalance threshold/);
});
