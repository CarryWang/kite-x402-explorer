import assert from 'node:assert/strict';
import test from 'node:test';
import { createMarketOracle } from '../src/lib/dynamic-fee-market-oracle.js';

const provider = ('0x' + '11'.repeat(20)) as `0x${string}`;
const client = ('0x' + '22'.repeat(20)) as `0x${string}`;

function oracle() {
  const value = createMarketOracle(undefined, 'local-key');
  value.registerProvider(provider, 100, 2000n, 1000);
  return value;
}

test('market updates reject timestamps earlier than the previous update without mutating state', () => {
  const value = oracle();
  const before = value.getMarketState(provider);
  assert.throws(
    () => value.updateUtilization(provider, 100, 999),
    /update timestamp cannot precede/i,
  );
  assert.deepEqual(value.getMarketState(provider), before);

  const atSameTime = value.updateUtilization(provider, 100, 1000);
  assert.equal(atSameTime.lastUpdatedTimestamp, 1000);
  assert.throws(
    () => value.updateUtilization(provider, 0, 1000 - 1),
    /update timestamp cannot precede/i,
  );
});

test('quotes reject timestamps earlier than the provider market update without counting them', () => {
  const value = oracle();
  assert.throws(
    () => value.generateQuote({ providerAddress: provider, clientAddress: client, priorityTier: 'standard' }, 999),
    /quote timestamp cannot precede/i,
  );
  assert.equal(value.getMarketState(provider)?.totalQuotesIssued, 0);

  value.updateUtilization(provider, 100, 1010);
  assert.throws(
    () => value.generateQuote({ providerAddress: provider, clientAddress: client, priorityTier: 'standard' }, 1009),
    /quote timestamp cannot precede/i,
  );
  assert.equal(value.getMarketState(provider)?.totalQuotesIssued, 0);
  assert.equal(
    value.generateQuote({ providerAddress: provider, clientAddress: client, priorityTier: 'standard' }, 1010).issuedAtTimestamp,
    1010,
  );
});
