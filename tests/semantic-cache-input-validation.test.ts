import assert from 'node:assert/strict';
import test from 'node:test';
import { SemanticCacheOracle, type CacheRegisterParams } from '../src/lib/semantic-cache-oracle.js';

const PROVIDER = '0x1111111111111111111111111111111111111111';

test('register rejects malformed params, blank or non-string fields without installing entries', () => {
  const oracle = new SemanticCacheOracle();

  assert.throws(
    () => oracle.register(null as unknown as CacheRegisterParams),
    /object/i,
  );
  assert.throws(
    () => oracle.register([] as unknown as CacheRegisterParams),
    /object/i,
  );
  assert.throws(
    () => oracle.register({
      prompt: 123 as unknown as string,
      responsePayload: 'answer',
      provider: PROVIDER,
      basePriceUsd: 1,
    }),
    /prompt cannot be empty/i,
  );
  assert.throws(
    () => oracle.register({
      prompt: '   ',
      responsePayload: 'answer',
      provider: PROVIDER,
      basePriceUsd: 1,
    }),
    /prompt cannot be empty/i,
  );
  assert.throws(
    () => oracle.register({
      prompt: 'valid prompt',
      responsePayload: 'answer',
      provider: '   ',
      basePriceUsd: 1,
    }),
    /provider cannot be empty/i,
  );
  assert.throws(
    () => oracle.register({
      prompt: 'valid prompt',
      responsePayload: 'answer',
      provider: 42 as unknown as string,
      basePriceUsd: 1,
    }),
    /provider cannot be empty/i,
  );
  assert.throws(
    () => oracle.register({
      prompt: 'valid prompt',
      responsePayload: { value: 1 } as unknown as string,
      provider: PROVIDER,
      basePriceUsd: 1,
    }),
    /response payload must be a string/i,
  );
  assert.throws(
    () => oracle.register({
      prompt: 'valid prompt',
      topic: 99 as unknown as string,
      responsePayload: 'answer',
      provider: PROVIDER,
      basePriceUsd: 1,
    }),
    /topic must be a string/i,
  );
  assert.throws(
    () => SemanticCacheOracle.hashPrompt('   '),
    /prompt cannot be empty/i,
  );
  assert.throws(
    () => SemanticCacheOracle.digestPayload(null as unknown as string),
    /response payload must be a string/i,
  );
  assert.equal(oracle.getMetrics().activeEntries, 0);
});

test('provider whitespace and casing are normalized across register, lookup, and invalidation', () => {
  const oracle = new SemanticCacheOracle('local-fixture-key');
  const entry = oracle.register({
    prompt: 'What is the fee tier?',
    topic: '   ',
    responsePayload: 'standard',
    provider: `  ${PROVIDER.toUpperCase()}  `,
    basePriceUsd: 1,
    ttlSeconds: 120,
  });

  assert.equal(entry.provider, PROVIDER.toLowerCase());
  assert.equal(entry.topic, 'general');

  const hit = oracle.lookup('What is the fee tier?', PROVIDER, entry.cachedAt);
  assert.equal(hit.hit, true);
  assert.equal(oracle.verifyIssuedProof(hit.proof!, entry.cachedAt), true);

  const paddedHit = oracle.lookup('What is the fee tier?', `  ${PROVIDER}  `, entry.cachedAt);
  assert.equal(paddedHit.hit, true);

  assert.equal(oracle.invalidateByProvider(`  ${PROVIDER.toUpperCase()}  `), 1);
  assert.equal(oracle.verifyIssuedProof(hit.proof!, entry.cachedAt), false);
  assert.equal(oracle.getMetrics(entry.cachedAt).activeEntries, 0);
});

test('rejected lookups and provider revocations do not skew cache telemetry', () => {
  const oracle = new SemanticCacheOracle();
  const entry = oracle.register({
    prompt: 'Cached question',
    responsePayload: 'cached answer',
    provider: PROVIDER,
    basePriceUsd: 1,
    ttlSeconds: 120,
  });

  const initialHit = oracle.lookup('Cached question', PROVIDER, entry.cachedAt);
  assert.equal(initialHit.hit, true);
  const before = oracle.getMetrics(entry.cachedAt);

  for (const badPrompt of ['', '   ', null as unknown as string]) {
    assert.throws(
      () => oracle.lookup(badPrompt, PROVIDER, entry.cachedAt),
      /prompt cannot be empty/i,
    );
  }
  for (const badProvider of ['', '   ', 123 as unknown as string]) {
    assert.throws(
      () => oracle.lookup('Cached question', badProvider, entry.cachedAt),
      /provider cannot be empty/i,
    );
    assert.throws(
      () => oracle.invalidateByProvider(badProvider),
      /provider cannot be empty/i,
    );
  }

  assert.deepEqual(oracle.getMetrics(entry.cachedAt), before);
});

test('invalidate rejects blank keys and normalizes padded uppercase hex cache keys', () => {
  const oracle = new SemanticCacheOracle();
  const entry = oracle.register({
    prompt: 'Key normalization test',
    responsePayload: 'ok',
    provider: PROVIDER,
    basePriceUsd: 1,
    ttlSeconds: 120,
  });

  assert.equal(oracle.invalidate(''), false);
  assert.equal(oracle.invalidate('   '), false);
  assert.equal(oracle.invalidate(null as unknown as string), false);
  assert.equal(oracle.getMetrics(entry.cachedAt).activeEntries, 1);

  assert.equal(oracle.invalidate(`  ${entry.cacheKey.toUpperCase()}  `), true);
  assert.equal(oracle.getMetrics(entry.cachedAt).activeEntries, 0);
});
