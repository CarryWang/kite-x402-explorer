import { describe, it, expect } from './vitest-compat.js';
import type { Hex } from 'viem';
import { evaluateDataAttestation, type DataAttestationRecord } from '../src/lib/data-attestation-anchor';

const baseRecord = (timestamp: number): DataAttestationRecord => ({
  datasetId: 'ds_timestamp_check',
  provider: '0x1234567890123456789012345678901234567890' as const,
  contentMerkleRoot: `0x${'aa'.repeat(32)}` as Hex,
  recordCount: 100,
  qualityScoreBps: 8000,
  schemaVersion: '1.0.0',
  timestamp,
  attestationNonce: `0x${'bb'.repeat(32)}` as Hex,
});

describe('DataAttestationAnchor timestamp validation', () => {
  it('rejects non-integer, negative and unsafe attestation timestamps', () => {
    for (const timestamp of [Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      const result = evaluateDataAttestation(baseRecord(timestamp), 500_000_000_000_000n, () => true);
      expect(result.isValid).toBe(false);
      expect(result.computedFeeUnits).toBe(0n);
      expect(result.qualityTier).toBe('unverified');
    }
  });

  it('still prices a verified attestation with a valid timestamp', () => {
    const result = evaluateDataAttestation(baseRecord(1_700_000_000), 500_000_000_000_000n, () => true);
    expect(result.isValid).toBe(true);
    expect(result.qualityTier).toBe('gold');
    expect(result.computedFeeUnits).toBe(400_000_000_000_000n);
  });
});
