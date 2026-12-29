import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createVaultPool,
  authorizeAgentCreditLine,
  drawLiquidityForPayment,
  type AgentCreditLine,
} from '../src/lib/agent-liquidity-vault.js';

const asset = '0x1111111111111111111111111111111111111111' as const;
const agent = '0x2222222222222222222222222222222222222222' as const;

function setup() {
  const pool = createVaultPool({
    name: 'credit-line-state',
    settlementAsset: asset,
    initialDepositWei: 1000n,
    reserveRatioBps: 1000,
  }, () => true);
  const credit = authorizeAgentCreditLine({
    pool,
    agentAddress: agent,
    creditLimitWei: 500n,
    velocityLimitWei: 100n,
    velocityWindowSeconds: 3600,
  });
  return { pool, credit };
}

test('draws reject negative or inconsistent credit-line balances before changing state', () => {
  const { pool, credit } = setup();
  const invalidStates: Array<[string, Partial<AgentCreditLine>]> = [
    ['negative drawn amount', { currentDrawnWei: -1n }],
    ['negative window total', { recentDrawnInWindowWei: -1n }],
    ['drawn above credit limit', { currentDrawnWei: 501n }],
    ['window total above velocity limit', { recentDrawnInWindowWei: 101n }],
    ['non-positive credit limit', { creditLimitWei: 0n }],
    ['non-positive velocity limit', { velocityLimitWei: -1n }],
  ];

  for (const [label, patch] of invalidStates) {
    const tampered = { ...credit, ...patch };
    assert.throws(
      () => drawLiquidityForPayment(pool, tampered, 10n, 1000),
      /credit line balance/i,
      label,
    );
    assert.equal(pool.availableLiquidityWei, 1000n, label);
    assert.equal(pool.allocatedLiquidityWei, 0n, label);
  }
});

test('valid boundary states still reach the specific credit and velocity checks', () => {
  const { pool, credit } = setup();

  assert.throws(
    () => drawLiquidityForPayment(pool, { ...credit, currentDrawnWei: 500n }, 1n, 1000),
    /credit limit/i,
  );
  assert.throws(
    () => drawLiquidityForPayment(pool, { ...credit, recentDrawnInWindowWei: 100n }, 1n, 1000),
    /velocity/i,
  );

  const drawn = drawLiquidityForPayment(pool, credit, 50n, 1000);
  assert.equal(drawn.pool.availableLiquidityWei, 950n);
  assert.equal(drawn.creditLine.currentDrawnWei, 50n);
});
