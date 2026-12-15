import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
import { evaluateDataAttestation } from '../src/lib/data-attestation-anchor.js';
const make = () => ({
  datasetId: 'data',
  provider: A,
  contentMerkleRoot: `0x${'11'.repeat(32)}` as const,
  recordCount: 10,
  qualityScoreBps: 3000,
  schemaVersion: 'v1',
  timestamp: 1000,
  attestationNonce: `0x${'22'.repeat(32)}` as const,
});
test('verifier argument mutation cannot upgrade a checked attestation discount', () => {
  const result = evaluateDataAttestation(make(), 1000n, (checked) => {
    checked.qualityScoreBps = 10000;
    return true;
  });
  assert.equal(result.qualityTier, 'bronze');
  assert.equal(result.computedFeeUnits, 1000n);
});
test('caller object reuse during verification cannot change the attested dataset volume', () => {
  const record = make();
  const result = evaluateDataAttestation(record, 1000n, () => {
    record.recordCount = 20000;
    record.datasetId = 'changed';
    return true;
  });
  assert.equal(result.datasetId, 'data');
  assert.equal(result.computedFeeUnits, 1000n);
});
