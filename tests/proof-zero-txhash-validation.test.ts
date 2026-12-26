import assert from 'node:assert/strict';
import test from 'node:test';
import { isProofRecord, proofRecordErrors } from '../src/lib/proof-schema.js';
import { getStoredProofs, importProofs } from '../src/services/proof-logger.js';
import type { PaymentProofRecord } from '../src/types/proof.js';

const address = '0x' + '11'.repeat(20);
const txHash = '0x' + 'ab'.repeat(32);
const zeroHash = '0x' + '00'.repeat(32);
const proof: PaymentProofRecord = {
  id: 'proof-1', timestamp: '2026-12-01T00:00:00Z', serviceName: 'weather', serviceDisplayName: 'Weather',
  endpointPath: '/', httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD',
  tokenAddress: address, amountFormatted: '1 pieUSD', amountRaw: '1000',
  payerAddress: address, payToAddress: address, status: 'settled', responseStatus: 200, txHash,
};

test('proof records reject the zero transaction hash as invalid evidence', () => {
  assert.equal(isProofRecord(proof), true);
  const invalid = { ...proof, txHash: zeroHash };
  assert.equal(isProofRecord(invalid), false);
  assert.match(proofRecordErrors(invalid).join(' '), /expected a nonzero/i);
});

test('stored and imported proofs exclude records with the zero transaction hash', () => {
  const invalid = { ...proof, id: 'zero-hash', txHash: zeroHash };
  let raw = JSON.stringify([proof, invalid]);
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => raw,
      setItem: (_key: string, value: string) => { raw = value; },
    },
  });
  assert.deepEqual(getStoredProofs(), [proof]);
  assert.deepEqual(importProofs([{ ...invalid, id: 'incoming-zero' }]), { added: 0, skipped: 0, total: 1 });
});
