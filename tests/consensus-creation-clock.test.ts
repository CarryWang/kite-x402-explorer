import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createConsensusProposal,
  submitAgentCommitment,
  evaluateConsensus,
  type AgentCommitment,
} from '../src/lib/multi-agent-consensus-engine.ts';

const client = ('0x' + '1'.repeat(40)) as `0x${string}`;
const agentA = ('0x' + 'a'.repeat(40)) as `0x${string}`;
const agentB = ('0x' + 'b'.repeat(40)) as `0x${string}`;
const hash = ('0x' + 'ab'.repeat(32)) as `0x${string}`;

const base = {
  proposalId: 'prop-creation-clock',
  clientAddress: client,
  rewardPoolWei: 1000n,
  quorumThreshold: 1,
  minNodes: 1,
  maxNodes: 2,
  durationSeconds: 300,
  currentTimestamp: 1000,
};

const commitment = (agentAddress: `0x${string}`): AgentCommitment => ({
  agentAddress,
  resultHash: hash,
  signature: '0xsig',
  computeUnits: 10n,
  submittedAt: 1010,
});

test('commitments dated before proposal creation are rejected without mutating the proposal', () => {
  const proposal = createConsensusProposal(base);
  assert.throws(
    () => submitAgentCommitment(proposal, commitment(agentA), 999),
    /precedes proposal creation/
  );
  assert.equal(proposal.status, 'open');
  assert.deepEqual(proposal.commitments, []);
  assert.equal(submitAgentCommitment(proposal, commitment(agentA), 1000).commitments.length, 1);
});

test('evaluation dated before proposal creation is rejected even when quorum is satisfied', () => {
  const proposal = submitAgentCommitment(createConsensusProposal(base), commitment(agentA), 1010);
  assert.throws(() => evaluateConsensus(proposal, 999), /precedes proposal creation/);
  assert.equal(proposal.status, 'evaluating');
  // A single vote can still tie under the updated quorum rule. Fill the remaining slot.
  const complete = submitAgentCommitment(proposal, commitment(agentB), 1010);
  const { result } = evaluateConsensus(complete, 1010);
  assert.equal(result.consensusReached, true);
});

test('stored invalid creation timestamps are rejected by commit and evaluation', () => {
  const proposal = createConsensusProposal(base);
  for (const createdAt of [Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5]) {
    const malformed = { ...proposal, createdAt };
    assert.throws(
      () => submitAgentCommitment(malformed, commitment(agentA), 1010),
      /Invalid proposal creation timestamp/
    );
    assert.throws(
      () => evaluateConsensus(malformed, 1010),
      /Invalid evaluation timestamp or deadline/
    );
  }
});
