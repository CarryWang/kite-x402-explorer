import test from 'node:test';
import assert from 'node:assert/strict';
import { createVaultPool, derivePoolId } from '../src/lib/agent-liquidity-vault.js';

const asset = '0x1111111111111111111111111111111111111111' as const;

test('vault creation rejects invalid timestamps before verifying the deposit', () => {
  for (const timestamp of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
    let verifications = 0;
    assert.throws(
      () => createVaultPool({
        name: 'invalid-clock',
        settlementAsset: asset,
        initialDepositWei: 100n,
        timestamp,
      }, () => {
        verifications++;
        return true;
      }),
      { name: 'RangeError', message: /creation timestamp/i },
      String(timestamp),
    );
    assert.equal(verifications, 0, String(timestamp));
  }
});

test('vault creation rejects invalid reserve ratios before verifying the deposit', () => {
  for (const reserveRatioBps of [999, 10001, Number.NaN, 1000.5]) {
    let verifications = 0;
    assert.throws(
      () => createVaultPool({
        name: 'invalid-reserve',
        settlementAsset: asset,
        initialDepositWei: 100n,
        reserveRatioBps,
      }, () => {
        verifications++;
        return true;
      }),
      /reserve ratio/i,
      String(reserveRatioBps),
    );
    assert.equal(verifications, 0, String(reserveRatioBps));
  }
});

test('valid creation timestamps still select the deterministic pool id', () => {
  const pool = createVaultPool({
    name: 'valid-clock',
    settlementAsset: asset,
    initialDepositWei: 100n,
    timestamp: 1234,
  }, () => true);

  assert.equal(pool.createdAt, 1234);
  assert.equal(pool.poolId, derivePoolId('valid-clock', asset, 1234));
});
