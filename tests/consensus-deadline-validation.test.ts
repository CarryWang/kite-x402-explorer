import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createConsensusProposal,
  submitAgentCommitment,
  evaluateConsensus,
  type AgentCommitment,
} from '../src/lib/multi-agent-consensus-engine.ts';

const client = '0x1111111111111111111111111111111111111111' as const;
const agent = '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' as const;
const hash = '0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef' as const;

const base = {
  proposalId: 'prop-timestamp-validation',
  clientAddress: client,
  rewardPoolWei: 1000n,
  quorumThreshold: 2,
  minNodes: 2,
  maxNodes: 3,
  durationSeconds: 300,
  currentTimestamp: 1000,
};

const commitment: AgentCommitment = {
  agentAddress: agent,
  resultHash: hash,
  signature: '0xsig',
  computeUnits: 100n,
  submittedAt: 1010,
};

test('createConsensusProposal rejects unsafe bounds and invalid deadlines', () => {
  for (const patch of [
    { minNodes: 1.5 },
    { maxNodes: Number.MAX_SAFE_INTEGER + 1 },
    { minNodes: Number.NaN },
  ]) {
    assert.throws(() => createConsensusProposal({ ...base, ...patch }), /Invalid node bounds/);
  }
  for (const quorumThreshold of [1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => createConsensusProposal({ ...base, quorumThreshold }), /Quorum threshold/);
  }
  for (const durationSeconds of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => createConsensusProposal({ ...base, durationSeconds }), /Duration must be positive/);
  }
  for (const currentTimestamp of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(
      () => createConsensusProposal({ ...base, currentTimestamp }),
      /Invalid proposal timestamp or deadline/
    );
  }
  assert.throws(
    () =>
      createConsensusProposal({
        ...base,
        currentTimestamp: Number.MAX_SAFE_INTEGER,
        durationSeconds: 1,
      }),
    /Invalid proposal timestamp or deadline/
  );
  const valid = createConsensusProposal(base);
  assert.equal(valid.createdAt, 1000);
  assert.equal(valid.deadlineTimestamp, 1300);
});

test('failed commitment submissions reject bad clocks without mutating the proposal', () => {
  const proposal = createConsensusProposal(base);
  for (const badClock of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(
      () => submitAgentCommitment(proposal, commitment, badClock),
      /Invalid commitment timestamp/
    );
  }
  assert.throws(
    () => submitAgentCommitment(proposal, commitment, 1301),
    /Consensus proposal deadline has expired/
  );
  assert.equal(proposal.status, 'open');
  assert.deepEqual(proposal.commitments, []);

  const atDeadline = submitAgentCommitment(proposal, commitment, 1300);
  assert.equal(atDeadline.commitments.length, 1);
  assert.equal(proposal.commitments.length, 0);
});

test('evaluateConsensus rejects invalid evaluation clocks and stored deadlines', () => {
  const proposal = createConsensusProposal({ ...base, quorumThreshold: 1, minNodes: 1, maxNodes: 2 });
  for (const badClock of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => evaluateConsensus(proposal, badClock), /Invalid evaluation timestamp or deadline/);
  }
  const malformed = { ...proposal, deadlineTimestamp: Number.MAX_SAFE_INTEGER + 1 };
  assert.throws(() => evaluateConsensus(malformed, 1000), /Invalid evaluation timestamp or deadline/);
  assert.equal(proposal.status, 'open');
});
