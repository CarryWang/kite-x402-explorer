import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createVaultPool,
  authorizeAgentCreditLine,
  drawLiquidityForPayment,
} from '../src/lib/agent-liquidity-vault.js';

const asset = '0x1111111111111111111111111111111111111111' as const;
const agent = '0x2222222222222222222222222222222222222222' as const;

function setup() {
  const pool = createVaultPool({
    name: 'velocity-window',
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

test('credit lines reject invalid velocity limits, windows and vault reserve ratios', () => {
  const pool = createVaultPool({
    name: 'params',
    settlementAsset: asset,
    initialDepositWei: 1000n,
  }, () => true);

  for (const velocityLimitWei of [0n, -1n]) {
    assert.throws(() => authorizeAgentCreditLine({
      pool,
      agentAddress: agent,
      creditLimitWei: 100n,
      velocityLimitWei,
    }), /velocity limit/i);
  }

  for (const velocityWindowSeconds of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => authorizeAgentCreditLine({
      pool,
      agentAddress: agent,
      creditLimitWei: 100n,
      velocityLimitWei: 100n,
      velocityWindowSeconds,
    }), /velocity window/i);
  }

  for (const reserveRatioBps of [Number.NaN, 1000.5]) {
    assert.throws(() => createVaultPool({
      name: 'bad-reserve',
      settlementAsset: asset,
      initialDepositWei: 1000n,
      reserveRatioBps,
    }, () => true), /reserve ratio/i);
  }
});

test('draws reject non-integer or negative timestamps', () => {
  const { pool, credit } = setup();

  for (const timestamp of [Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5]) {
    assert.throws(() => drawLiquidityForPayment(pool, credit, 10n, timestamp), /timestamp/i);
  }
  assert.equal(pool.availableLiquidityWei, 1000n);
  assert.equal(credit.currentDrawnWei, 0n);
});

test('an earlier timestamp cannot roll back the velocity window', () => {
  const { pool, credit } = setup();
  const drawn = drawLiquidityForPayment(pool, credit, 60n, 1_000_000);
  assert.throws(
    () => drawLiquidityForPayment(drawn.pool, drawn.creditLine, 10n, 500_000),
    /earlier than the previous draw/i,
  );
  assert.throws(
    () => drawLiquidityForPayment(drawn.pool, drawn.creditLine, 41n, 1_000_001),
    /velocity/i,
  );
  const rest = drawLiquidityForPayment(drawn.pool, drawn.creditLine, 40n, 1_000_001);
  assert.equal(rest.creditLine.recentDrawnInWindowWei, 100n);
  assert.throws(
    () => drawLiquidityForPayment(rest.pool, rest.creditLine, 1n, 1_000_002),
    /velocity/i,
  );
  assert.equal(
    drawLiquidityForPayment(rest.pool, rest.creditLine, 1n, 1_000_001 + 3_600_000).creditLine.recentDrawnInWindowWei,
    1n,
  );
});

test('draws reject malformed credit-line window metadata', () => {
  const { pool, credit } = setup();

  for (const velocityWindowSeconds of [0, -1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER]) {
    assert.throws(
      () => drawLiquidityForPayment(pool, { ...credit, velocityWindowSeconds }, 10n, 1000),
      /velocity window/i,
    );
  }
  assert.throws(
    () => drawLiquidityForPayment(pool, { ...credit, lastDrawTimestamp: Number.NaN }, 10n, 1000),
    /timestamp/i,
  );
});
