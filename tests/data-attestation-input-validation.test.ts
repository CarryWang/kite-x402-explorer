import assert from 'node:assert/strict';
import test from 'node:test';
import type { Hex } from 'viem';
import {
  evaluateDataAttestation,
  hashPair,
  isValidBytes32,
  verifyMerkleInclusion,
  type DataAttestationRecord,
} from '../src/lib/data-attestation-anchor.ts';

const PROVIDER = '0x1234567890123456789012345678901234567890' as const;
const ROOT = `0x${'aa'.repeat(32)}` as Hex;
const NONCE = `0x${'bb'.repeat(32)}` as Hex;
const ZERO_HASH = `0x${'00'.repeat(32)}` as Hex;
const LEAF_A = `0x${'11'.repeat(32)}` as Hex;
const LEAF_B = `0x${'22'.repeat(32)}` as Hex;

function makeRecord(overrides: Partial<DataAttestationRecord> = {}): DataAttestationRecord {
  return {
    datasetId: 'ds_validation_guard',
    provider: PROVIDER,
    contentMerkleRoot: ROOT,
    recordCount: 500,
    qualityScoreBps: 8500,
    schemaVersion: '1.0.0',
    timestamp: 1_700_000_000,
    attestationNonce: NONCE,
    ...overrides,
  };
}

test('rejects all-zero Merkle roots and attestation nonces before invoking verifier', () => {
  let verifierCalls = 0;
  const verifier = () => {
    verifierCalls += 1;
    return true;
  };

  const zeroRoot = evaluateDataAttestation(makeRecord({ contentMerkleRoot: ZERO_HASH }), 1000n, verifier);
  assert.equal(zeroRoot.isValid, false);
  assert.equal(zeroRoot.computedFeeUnits, 0n);
  assert.equal(zeroRoot.qualityTier, 'unverified');
  assert.match(zeroRoot.rejectionReason ?? '', /non-zero/i);

  const zeroNonce = evaluateDataAttestation(makeRecord({ attestationNonce: ZERO_HASH }), 1000n, verifier);
  assert.equal(zeroNonce.isValid, false);
  assert.equal(zeroNonce.computedFeeUnits, 0n);
  assert.equal(zeroNonce.qualityTier, 'unverified');
  assert.match(zeroNonce.rejectionReason ?? '', /nonce/i);

  assert.equal(verifierCalls, 0);
});

test('rejects blank and non-string schema versions before invoking verifier', () => {
  let verifierCalls = 0;
  const verifier = () => {
    verifierCalls += 1;
    return true;
  };

  for (const schemaVersion of ['', '   ', null, 1, ['1.0.0']]) {
    const result = evaluateDataAttestation(
      makeRecord({ schemaVersion: schemaVersion as unknown as string }),
      1000n,
      verifier,
    );
    assert.equal(result.isValid, false, String(schemaVersion));
    assert.equal(result.computedFeeUnits, 0n, String(schemaVersion));
    assert.match(result.rejectionReason ?? '', /schema version/i, String(schemaVersion));
  }

  assert.equal(verifierCalls, 0);
});

test('rejects non-object records and array/non-string fields without throwing', () => {
  for (const badRecord of [null, undefined, [], 'bad', 42]) {
    const result = evaluateDataAttestation(badRecord as unknown as DataAttestationRecord, 1000n, () => true);
    assert.equal(result.isValid, false);
    assert.equal(result.datasetId, '');
    assert.equal(result.computedFeeUnits, 0n);
  }

  const badDatasetId = evaluateDataAttestation(
    makeRecord({ datasetId: 123 as unknown as string }),
    1000n,
    () => true,
  );
  assert.equal(badDatasetId.isValid, false);
  assert.equal(badDatasetId.datasetId, '');

  const wrappedProvider = evaluateDataAttestation(
    makeRecord({ provider: [PROVIDER] as unknown as `0x${string}` }),
    1000n,
    () => true,
  );
  assert.equal(wrappedProvider.isValid, false);
  assert.match(wrappedProvider.rejectionReason ?? '', /provider/i);

  const wrappedRoot = evaluateDataAttestation(
    makeRecord({ contentMerkleRoot: [ROOT] as unknown as Hex }),
    1000n,
    () => true,
  );
  assert.equal(wrappedRoot.isValid, false);
  assert.match(wrappedRoot.rejectionReason ?? '', /merkle root/i);

  assert.equal(isValidBytes32([ROOT] as unknown as string), false);
  assert.equal(isValidBytes32(null as unknown as string), false);

  const expectedRoot = hashPair(LEAF_A, LEAF_B);
  assert.equal(
    verifyMerkleInclusion([LEAF_A] as unknown as Hex, [LEAF_B], expectedRoot, 0),
    false,
  );
  assert.equal(
    verifyMerkleInclusion(LEAF_A, [[LEAF_B] as unknown as Hex], expectedRoot, 0),
    false,
  );
});

test('rejects unsafe integer recordCount values', () => {
  const result = evaluateDataAttestation(
    makeRecord({ recordCount: Number.MAX_SAFE_INTEGER + 1 }),
    1000n,
    () => true,
  );
  assert.equal(result.isValid, false);
  assert.equal(result.computedFeeUnits, 0n);
  assert.match(result.rejectionReason ?? '', /safe integer/i);
});

test('valid non-zero attestation records continue to price and verify Merkle inclusion', () => {
  const result = evaluateDataAttestation(makeRecord(), 1000n, () => true);
  assert.equal(result.isValid, true);
  assert.equal(result.qualityTier, 'gold');
  assert.equal(result.computedFeeUnits, 800n);

  const expectedRoot = hashPair(LEAF_A, LEAF_B);
  assert.equal(verifyMerkleInclusion(LEAF_A, [LEAF_B], expectedRoot, 0), true);
  assert.equal(verifyMerkleInclusion(LEAF_B, [LEAF_A], expectedRoot, 1), true);
});
