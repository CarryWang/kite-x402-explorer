import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createConsensusProposal,
  submitAgentCommitment,
  type AgentCommitment,
} from '../src/lib/multi-agent-consensus-engine.ts';

const client = '0x1111111111111111111111111111111111111111' as const;
const agent = '0xAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAaAa' as const;
const resultHash = ('0x' + 'ab'.repeat(32)) as `0x${string}`;

const baseProposal = {
  proposalId: 'prop-input-validation',
  clientAddress: client,
  rewardPoolWei: 1000n,
  quorumThreshold: 2,
  minNodes: 2,
  maxNodes: 3,
  durationSeconds: 300,
  currentTimestamp: 1000,
};

test('createConsensusProposal rejects malformed or zero client addresses', () => {
  for (const clientAddress of [
    '0x1234',
    '0x' + 'g'.repeat(40),
    '0x' + '0'.repeat(40),
    '1111111111111111111111111111111111111111',
  ]) {
    assert.throws(
      () => createConsensusProposal({ ...baseProposal, clientAddress: clientAddress as `0x${string}` }),
      /Valid client EVM address required/
    );
  }

  const proposal = createConsensusProposal(baseProposal);
  assert.equal(proposal.clientAddress, client);
});

test('submitAgentCommitment rejects malformed addresses and result hashes', () => {
  const proposal = createConsensusProposal(baseProposal);
  const commitment: AgentCommitment = {
    agentAddress: agent,
    resultHash,
    signature: '0xsig',
    computeUnits: 10n,
    submittedAt: 1010,
  };

  for (const agentAddress of [
    '0x1234',
    '0x' + 'z'.repeat(40),
    '0x' + '0'.repeat(40),
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  ]) {
    assert.throws(
      () => submitAgentCommitment(proposal, { ...commitment, agentAddress: agentAddress as `0x${string}` }, 1010),
      /Invalid agent EVM address/
    );
  }

  for (const badHash of [
    '0x1234',
    '0x' + 'zz'.repeat(32),
    'ab'.repeat(32),
    '0x' + 'ab'.repeat(31),
    '0x' + 'ab'.repeat(33),
    '0x' + '0'.repeat(64),
  ]) {
    assert.throws(
      () => submitAgentCommitment(proposal, { ...commitment, resultHash: badHash as `0x${string}` }, 1010),
      /Invalid cryptographic result hash/
    );
  }

  assert.equal(proposal.commitments.length, 0);
  const updated = submitAgentCommitment(proposal, commitment, 1010);
  assert.equal(updated.commitments.length, 1);
});

test('submitAgentCommitment rejects malformed commitments and submission timestamps', () => {
  const proposal = createConsensusProposal(baseProposal);
  const commitment: AgentCommitment = {
    agentAddress: agent,
    resultHash,
    signature: '0xsig',
    computeUnits: 10n,
    submittedAt: 1010,
  };

  for (const malformed of [null, undefined, 'commitment', 123, []]) {
    assert.throws(
      () => submitAgentCommitment(proposal, malformed as unknown as AgentCommitment, 1010),
      /Agent commitment must be an object/
    );
  }

  for (const signature of [undefined, null, 123, {}, '   ']) {
    assert.throws(
      () => submitAgentCommitment(proposal, { ...commitment, signature: signature as string }, 1010),
      /Agent cryptographic signature required/
    );
  }

  for (const submittedAt of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '1010']) {
    assert.throws(
      () => submitAgentCommitment(proposal, { ...commitment, submittedAt: submittedAt as number }, 1010),
      /Invalid commitment submission timestamp/
    );
  }

  assert.equal(proposal.commitments.length, 0);
});
