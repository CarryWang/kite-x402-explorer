import assert from 'node:assert/strict';
import test from 'node:test';
import { createMarketOracle } from '../src/lib/dynamic-fee-market-oracle.ts';

const provider = '0x1111111111111111111111111111111111111111' as const;
const client = '0x2222222222222222222222222222222222222222' as const;
const zero = '0x0000000000000000000000000000000000000000' as const;

test('market oracle rejects zero provider and client addresses', () => {
  const oracle = createMarketOracle(undefined, 'local-key');
  assert.throws(() => oracle.registerProvider(zero, 100, 2000n, 1000), /invalid evm address/i);
  assert.throws(() => oracle.updateUtilization(zero, 1, 1000), /invalid evm address/i);
  assert.throws(() => oracle.getMarketState(zero), /invalid evm address/i);
  assert.throws(
    () => oracle.generateQuote({ providerAddress: zero, clientAddress: client, priorityTier: 'standard' }, 1000),
    /invalid evm address/i,
  );
  assert.throws(
    () => oracle.generateQuote({ providerAddress: provider, clientAddress: zero, priorityTier: 'standard' }, 1000),
    /invalid evm address/i,
  );
});

test('non-string addresses are rejected with the same validation error', () => {
  const oracle = createMarketOracle(undefined, 'local-key');
  for (const address of [undefined, null, 42] as unknown[]) {
    assert.throws(
      () => oracle.registerProvider(address as `0x${string}`, 100, 2000n, 1000),
      /invalid evm address/i,
    );
  }
});

test('nonzero addresses continue to register and quote normally', () => {
  const oracle = createMarketOracle(undefined, 'local-key');
  oracle.registerProvider(provider, 100, 2000n, 1000);
  const quote = oracle.generateQuote(
    { providerAddress: provider, clientAddress: client, priorityTier: 'standard' },
    1000,
  );
  assert.equal(quote.providerAddress, provider);
  assert.equal(quote.clientAddress, client);
  assert.equal(oracle.verifyQuote(quote, 1010).valid, true);
});
