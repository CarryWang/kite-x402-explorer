import test from 'node:test';
import assert from 'node:assert/strict';
const A = '0x1111111111111111111111111111111111111111' as const;
const B = '0x2222222222222222222222222222222222222222' as const;
const C = '0x3333333333333333333333333333333333333333' as const;
import { SemanticCacheOracle, type CacheHitProof } from '../src/lib/semantic-cache-oracle.js';

function oracle() {
  const instance = new SemanticCacheOracle('local-only-fixture-key');
  instance.register({ prompt: 'task', responsePayload: 'result', provider: A, basePriceUsd: 1, ttlSeconds: 100 });
  return instance;
}

test('non-finite and negative proof clocks cannot authenticate an expired discount entitlement', () => {
  const instance = oracle();
  const proof = instance.lookup('task', A).proof!;
  for (const now of [NaN, Infinity, -1]) assert.equal(instance.verifyIssuedProof(proof, now), false);
});

test('invalid lookup clocks fail before changing cache telemetry', () => {
  const instance = oracle();
  const before = instance.getMetrics();
  assert.throws(() => instance.lookup('task', A, NaN), /time|clock/i);
  assert.deepEqual(instance.getMetrics(), before);
});

test('unrepresentable lifetimes are rejected before a cache entry is installed', () => {
  const instance = new SemanticCacheOracle();
  assert.throws(() => instance.register({ prompt: 'task', responsePayload: 'result', provider: A,
    basePriceUsd: 1, ttlSeconds: Number.MAX_SAFE_INTEGER }), /time|TTL|expiry|lifetime/i);
  assert.equal(instance.getMetrics().activeEntries, 0);
});

test('valid issued proofs remain usable before and rejected at their deadline', () => {
  const instance = oracle();
  const result = instance.lookup('task', A);
  assert.equal(instance.verifyIssuedProof(result.proof!, result.entry!.cachedAt), true);
  assert.equal(instance.verifyIssuedProof(result.proof!, result.entry!.expiresAt), false);
});

test('semantic cache expiry is checked from the authenticated proof snapshot', () => {
  const instance = oracle();
  const issued = instance.lookup('task', A).proof!;
  let reads = 0;
  const supplied = Object.defineProperty({ ...issued }, 'validUntil', {
    // 旧155的两次时间检查看到未来，MAC序列化随后读到已签名的旧过期值。
    get() { return ++reads <= 2 ? issued.validUntil + 1000 : issued.validUntil; },
  });
  const accepted = SemanticCacheOracle.verifyProof(supplied, issued.validUntil + 1, 'local-only-fixture-key', () => true);
  assert.equal(accepted, false);
  assert.equal(reads, 1);
});

test('semantic cache activity lookup cannot rewrite authenticated fields or caller proof', () => {
  const instance = oracle();
  const result = instance.lookup('task', A);
  const supplied = { ...result.proof! };
  const before = { ...supplied };
  const accepted = SemanticCacheOracle.verifyProof(supplied, result.entry!.cachedAt, 'local-only-fixture-key', (candidate) => {
    // 回调只获得用于查询的独立副本；其局部注释不能替换后续MAC输入或原对象。
    candidate.validUntil += 2;
    candidate.effectivePriceUsd += 0.1;
    candidate.provider = B;
    return true;
  });
  assert.equal(accepted, true);
  assert.deepEqual(supplied, before);
});

test('semantic cache requires literal true from synchronous activity verifiers', () => {
  const instance = oracle();
  const result = instance.lookup('task', A);
  const returns: unknown[] = [1, 'approved', {}, [], Promise.resolve(false), Promise.resolve(true)];
  const approvals = returns.map((value) => SemanticCacheOracle.verifyProof(result.proof!, result.entry!.cachedAt,
    'local-only-fixture-key', (() => value) as (proof: CacheHitProof) => boolean));
  assert.deepEqual(approvals, returns.map(() => false));
});

test('semantic cache keeps genuine approval exact expiry and revoked generations', () => {
  const instance = oracle();
  const result = instance.lookup('task', A);
  const issued = result.proof!;
  assert.equal(instance.verifyIssuedProof(issued, result.entry!.cachedAt), true);
  assert.equal(SemanticCacheOracle.verifyProof(issued, result.entry!.cachedAt, 'local-only-fixture-key', () => true), true);
  assert.equal(instance.verifyIssuedProof(issued, issued.validUntil), false);
  instance.invalidate(issued.cacheKey);
  assert.equal(instance.verifyIssuedProof(issued, result.entry!.cachedAt), false);
});

test('semantic cache keeps invalid clocks signatures and activity errors fail closed', () => {
  const instance = oracle();
  const result = instance.lookup('task', A);
  let calls = 0;
  const active = () => { calls++; return true; };
  for (const now of [NaN, Infinity, -1, 1.5]) {
    assert.equal(SemanticCacheOracle.verifyProof(result.proof!, now, 'local-only-fixture-key', active), false);
  }
  assert.equal(SemanticCacheOracle.verifyProof({ ...result.proof!, proofSignature: 'invalid' }, result.entry!.cachedAt,
    'local-only-fixture-key', active), false);
  assert.equal(calls, 0);
  assert.equal(SemanticCacheOracle.verifyProof(result.proof!, result.entry!.cachedAt, 'local-only-fixture-key', () => false), false);
  assert.equal(SemanticCacheOracle.verifyProof(result.proof!, result.entry!.cachedAt, 'local-only-fixture-key', () => { throw new Error('fixture lookup failed'); }), false);
});

test('semantic cache keeps local unsigned hits separate from authenticated entitlements', () => {
  const instance = new SemanticCacheOracle();
  instance.register({ prompt: 'local-task', responsePayload: 'local-result', provider: C, basePriceUsd: 2, ttlSeconds: 60 });
  const result = instance.lookup('local-task', C);
  assert.equal(result.hit, true);
  assert.equal(result.proof!.proofSignature, '');
  assert.equal(instance.verifyIssuedProof(result.proof!, result.entry!.cachedAt), false);
  assert.equal(SemanticCacheOracle.verifyProof(result.proof!, result.entry!.cachedAt), false);
});
