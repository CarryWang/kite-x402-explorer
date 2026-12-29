import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateAgentCreditLine, type ZKReputationProof } from '../src/lib/zk-reputation-credit.ts';

const makeProof = (): ZKReputationProof => ({ agentAddress: '0x1111111111111111111111111111111111111111', reputationScore: 300,
  nullifierHash: `0x${'11'.repeat(32)}`, attestationDigest: `0x${'22'.repeat(32)}`, issuedAtTimestamp: 10, expiresAtTimestamp: 100 });

test('credit belongs to the captured proof even when the verifier changes both inputs', () => {
  const proof = makeProof();
  const result = evaluateAgentCreditLine(proof, { currentTimestamp: 50, verifyAttestation(candidate) {
    candidate.reputationScore = 1000;
    candidate.agentAddress = '0x2222222222222222222222222222222222222222';
    proof.reputationScore = 1000;
    proof.expiresAtTimestamp = 10000;
    return true;
  } });
  assert.equal(result.agentAddress, '0x1111111111111111111111111111111111111111');
  assert.equal(result.tier, 'bronze');
  assert.equal(result.maxCreditLimitWei, 50_000_000_000_000_000n);
  assert.equal(result.expiresAtTimestamp, 100);
});

test('truthy verifier data cannot grant credit', () => {
  const result = evaluateAgentCreditLine(makeProof(), { currentTimestamp: 50, verifyAttestation: (() => 'verified') as any });
  assert.equal(result.isEligibleForPostSettlement, false);
  assert.equal(result.maxCreditLimitWei, 0n);
});

test('a valid immutable proof retains normal credit behavior', () => {
  const proof = { ...makeProof(), reputationScore: 900 };
  assert.equal(evaluateAgentCreditLine(proof, { currentTimestamp: 50, verifyAttestation: () => true }).maxCreditLimitWei, 5_000_000_000_000_000_000n);
});

test('a verifier that throws on a malformed proof yields an unverified profile', () => {
  const proof = { ...makeProof(), reputationScore: 900 };
  const result = evaluateAgentCreditLine(proof, { currentTimestamp: 50, verifyAttestation: () => {
    throw new Error('malformed attestation');
  } });
  assert.equal(result.tier, 'unverified');
  assert.equal(result.maxCreditLimitWei, 0n);
  assert.equal(result.isEligibleForPostSettlement, false);
});
