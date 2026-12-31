import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createVaultPool,
  authorizeAgentCreditLine,
} from '../src/lib/agent-liquidity-vault.js';

const asset = '0x1111111111111111111111111111111111111111' as const;
const agent = '0x2222222222222222222222222222222222222222' as const;
const zeroAddress = '0x0000000000000000000000000000000000000000' as const;

test('vault creation rejects blank names and invalid settlement assets before verifying deposits', () => {
  for (const name of ['', '   ', '\t\n', 42, null, undefined]) {
    let verifications = 0;
    assert.throws(
      () => createVaultPool({
        name: name as string,
        settlementAsset: asset,
        initialDepositWei: 100n,
      }, () => {
        verifications++;
        return true;
      }),
      /Vault name must be a non-empty string/,
      String(name),
    );
    assert.equal(verifications, 0, String(name));
  }

  for (const settlementAsset of [zeroAddress, '0x1234', 'not-an-address', '']) {
    let verifications = 0;
    assert.throws(
      () => createVaultPool({
        name: 'invalid-asset',
        settlementAsset: settlementAsset as typeof asset,
        initialDepositWei: 100n,
      }, () => {
        verifications++;
        return true;
      }),
      /Invalid settlement asset address/,
      settlementAsset,
    );
    assert.equal(verifications, 0, settlementAsset);
  }
});

test('credit lines reject zero addresses and malformed agent addresses', () => {
  const pool = createVaultPool({
    name: 'valid-pool',
    settlementAsset: asset,
    initialDepositWei: 100n,
  }, () => true);

  for (const agentAddress of [zeroAddress, '0x1234', 'not-an-address', '']) {
    assert.throws(
      () => authorizeAgentCreditLine({
        pool,
        agentAddress: agentAddress as typeof agent,
        creditLimitWei: 10n,
        velocityLimitWei: 10n,
      }),
      /Invalid agent address/,
      agentAddress,
    );
  }

  const line = authorizeAgentCreditLine({
    pool,
    agentAddress: agent,
    creditLimitWei: 10n,
    velocityLimitWei: 10n,
  });
  assert.equal(line.agentAddress, agent);
  assert.equal(line.poolId, pool.poolId);
});
