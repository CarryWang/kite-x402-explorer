import test from 'node:test';
import assert from 'node:assert/strict';
const C = `0x${'33'.repeat(20)}` as const;
const D = `0x${'44'.repeat(20)}` as const;
import {
  createVaultPool,
  depositToVault,
} from '../src/lib/agent-liquidity-vault.js';
const make = () => ({
  name: 'pool',
  settlementAsset: C,
  initialDepositWei: 100n,
  timestamp: 1000,
});
test('verified initial deposit terms cannot be rewritten by the funding callback', () => {
  const params = make();
  const pool = createVaultPool(params, (checked) => {
    checked.initialDepositWei = 999n;
    params.settlementAsset = D as typeof C;
    return true;
  });
  assert.equal(pool.totalDepositedWei, 100n);
  assert.equal(pool.settlementAsset, C);
});
test('later deposit verification cannot corrupt the preceding pool or new accounting', () => {
  const pool = createVaultPool(make(), () => true);
  const next = depositToVault(pool, 10n, (checked) => {
    checked.totalDepositedWei = 999n;
    checked.availableLiquidityWei = 999n;
    return true;
  });
  assert.equal(pool.totalDepositedWei, 100n);
  assert.equal(next.totalDepositedWei, 110n);
  assert.equal(next.availableLiquidityWei, 110n);
});
