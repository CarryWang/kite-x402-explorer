import assert from 'node:assert/strict';
import test from 'node:test';
import type { Hex } from 'viem';
import { hashPair, verifyMerkleInclusion } from '../src/lib/data-attestation-anchor.ts';

const LEAF_A = `0x${'11'.repeat(32)}` as Hex;
const LEAF_B = `0x${'22'.repeat(32)}` as Hex;
const root = hashPair(LEAF_A, LEAF_B);

test('malformed Merkle proofs are rejected without throwing', () => {
  for (const proof of [null, undefined, {}, '0x', 42, { length: 1, 0: LEAF_B }]) {
    let result = true;
    assert.doesNotThrow(() => {
      result = verifyMerkleInclusion(LEAF_A, proof as unknown as Hex[], root, 0);
    });
    assert.equal(result, false, String(proof));
  }
});

test('invalid siblings and out-of-range indices still return false', () => {
  assert.equal(verifyMerkleInclusion(LEAF_A, [LEAF_B], root, 0), true);
  assert.equal(verifyMerkleInclusion(LEAF_A, ['0x1234' as Hex], root, 0), false);
  assert.equal(verifyMerkleInclusion(LEAF_A, [LEAF_B], root, 2), false);
});
