import assert from 'node:assert/strict';
import test from 'node:test';
import { createConsensusProposal, submitAgentCommitment, evaluateConsensus, type AgentCommitment } from '../src/lib/multi-agent-consensus-engine.ts';

const hash = `0x${'11'.repeat(32)}` as const;
const proposal = () => createConsensusProposal({ proposalId: 'local-proposal', clientAddress: '0x1111111111111111111111111111111111111111',
  rewardPoolWei: 100n, quorumThreshold: 2, minNodes: 2, maxNodes: 2, durationSeconds: 100, currentTimestamp: 10 });
const commitment = (digit: string): AgentCommitment => ({ agentAddress: `0x${digit.repeat(40)}`, resultHash: hash, signature: 'local-fixture', computeUnits: 1n, submittedAt: 11 });

test('changing the submission object cannot rewrite a retained vote or reward weight', () => {
  const first = commitment('2');
  let state = submitAgentCommitment(proposal(), first, 11);
  first.resultHash = `0x${'33'.repeat(32)}`;
  first.computeUnits = 99n;
  state = submitAgentCommitment(state, commitment('3'), 12);
  const { result } = evaluateConsensus(state, 12);
  assert.equal(result.consensusReached, true);
  assert.equal(result.payouts[`0x${'2'.repeat(40)}`], 50n);
  assert.equal(result.payouts[`0x${'3'.repeat(40)}`], 50n);
});

test('an earlier proposal snapshot cannot change a later proposal vote', () => {
  const earlier = submitAgentCommitment(proposal(), commitment('2'), 11);
  const later = submitAgentCommitment(earlier, commitment('3'), 12);
  earlier.commitments[0].computeUnits = 99n;
  const { result } = evaluateConsensus(later, 12);
  assert.equal(result.payouts[`0x${'2'.repeat(40)}`], 50n);
});
