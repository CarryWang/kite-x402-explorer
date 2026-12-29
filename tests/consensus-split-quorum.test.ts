import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createConsensusProposal,
  submitAgentCommitment,
  evaluateConsensus,
  type AgentCommitment,
} from '../src/lib/multi-agent-consensus-engine.js';

const client = '0x1111111111111111111111111111111111111111' as const;
const agentA = '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' as const;
const agentB = '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' as const;
const agentC = '0xCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC' as const;
const agentD = '0xDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD' as const;
const agentE = '0xEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE' as const;

const hashA = ('0x' + 'aa'.repeat(32)) as `0x${string}`;
const hashB = ('0x' + 'bb'.repeat(32)) as `0x${string}`;
const hashC = ('0x' + 'cc'.repeat(32)) as `0x${string}`;

function makeCommitment(
  agentAddress: `0x${string}`,
  resultHash: `0x${string}`,
  submittedAt: number,
  computeUnits = 100n
): AgentCommitment {
  return {
    agentAddress,
    resultHash,
    signature: `sig-${agentAddress.slice(2, 6)}`,
    computeUnits,
    submittedAt,
  };
}

test('split 2-of-4 tie fails consensus and refunds client regardless of submission order', () => {
  for (const firstBatchHash of [hashA, hashB]) {
    const secondBatchHash = firstBatchHash === hashA ? hashB : hashA;
    let proposal = createConsensusProposal({
      proposalId: 'prop-split-tie',
      clientAddress: client,
      rewardPoolWei: 500_000n,
      quorumThreshold: 2,
      minNodes: 2,
      maxNodes: 4,
      durationSeconds: 300,
      currentTimestamp: 1000,
    });

    proposal = submitAgentCommitment(proposal, makeCommitment(agentA, firstBatchHash, 1010), 1010);
    proposal = submitAgentCommitment(proposal, makeCommitment(agentB, firstBatchHash, 1020), 1020);
    proposal = submitAgentCommitment(proposal, makeCommitment(agentC, secondBatchHash, 1030), 1030);
    proposal = submitAgentCommitment(proposal, makeCommitment(agentD, secondBatchHash, 1040), 1040);

    const { proposal: finalized, result } = evaluateConsensus(proposal, 1050);
    assert.equal(finalized.status, 'consensus_failed');
    assert.equal(finalized.winningHash, undefined);
    assert.equal(result.consensusReached, false);
    assert.equal(result.winningHash, undefined);
    assert.deepEqual(result.agreeingNodes, []);
    assert.deepEqual(result.dissentingNodes, [agentA, agentB, agentC, agentD]);
    assert.deepEqual(result.payouts, {});
    assert.equal(result.clientRefundWei, 500_000n);
  }
});

test('tied quorum waits while tie-breaking capacity remains, then resolves or refunds accurately', () => {
  let proposal = createConsensusProposal({
    proposalId: 'prop-tie-breaker',
    clientAddress: client,
    rewardPoolWei: 900_000n,
    quorumThreshold: 2,
    minNodes: 2,
    maxNodes: 5,
    durationSeconds: 300,
    currentTimestamp: 1000,
  });

  proposal = submitAgentCommitment(proposal, makeCommitment(agentA, hashA, 1010), 1010);
  proposal = submitAgentCommitment(proposal, makeCommitment(agentB, hashA, 1020), 1020);
  proposal = submitAgentCommitment(proposal, makeCommitment(agentC, hashB, 1030), 1030);
  proposal = submitAgentCommitment(proposal, makeCommitment(agentD, hashB, 1040), 1040);

  // At 2-vs-2 with 1 node slot remaining before deadline, consensus is not yet decided
  assert.throws(
    () => evaluateConsensus(proposal, 1050),
    /Consensus not yet reached; waiting for additional nodes or expiration/
  );

  // Branch 1: 5th node breaks the tie in favor of hashB (3 vs 2)
  const brokenTie = submitAgentCommitment(proposal, makeCommitment(agentE, hashB, 1060), 1060);
  const { proposal: wonProposal, result: wonResult } = evaluateConsensus(brokenTie, 1060);
  assert.equal(wonProposal.status, 'consensus_reached');
  assert.equal(wonResult.consensusReached, true);
  assert.equal(wonResult.winningHash, hashB);
  assert.deepEqual(wonResult.agreeingNodes, [agentC, agentD, agentE]);
  assert.deepEqual(wonResult.dissentingNodes, [agentA, agentB]);
  assert.equal(wonResult.clientRefundWei, 0n);

  // Branch 2: 5th node submits a third distinct hash (2-2-1 deadlock at maxNodes)
  const threeWaySplit = submitAgentCommitment(proposal, makeCommitment(agentE, hashC, 1060), 1060);
  const { proposal: failedProposal, result: failedResult } = evaluateConsensus(threeWaySplit, 1060);
  assert.equal(failedProposal.status, 'consensus_failed');
  assert.equal(failedResult.consensusReached, false);
  assert.equal(failedResult.clientRefundWei, 900_000n);
});

test('early overtakeable quorum waits until margin cannot be overtaken or deadline expires', () => {
  let proposal = createConsensusProposal({
    proposalId: 'prop-overtakeable',
    clientAddress: client,
    rewardPoolWei: 600_000n,
    quorumThreshold: 2,
    minNodes: 2,
    maxNodes: 5,
    durationSeconds: 300,
    currentTimestamp: 1000,
  });

  // Two early nodes submit hashA, leaving 3 open slots that could outvote hashA 3-to-2
  proposal = submitAgentCommitment(proposal, makeCommitment(agentA, hashA, 1010), 1010);
  proposal = submitAgentCommitment(proposal, makeCommitment(agentB, hashA, 1020), 1020);

  assert.throws(
    () => evaluateConsensus(proposal, 1030),
    /Consensus not yet reached; waiting for additional nodes or expiration/
  );

  // If no other nodes join before expiration, the 2-node quorum finalizes after deadline
  const { result: expiredWin } = evaluateConsensus(proposal, 1301);
  assert.equal(expiredWin.consensusReached, true);
  assert.equal(expiredWin.winningHash, hashA);

  // If 3 remaining nodes join before expiration with hashB, hashB wins 3-to-2
  let overtaken = submitAgentCommitment(proposal, makeCommitment(agentC, hashB, 1040), 1040);
  overtaken = submitAgentCommitment(overtaken, makeCommitment(agentD, hashB, 1050), 1050);
  overtaken = submitAgentCommitment(overtaken, makeCommitment(agentE, hashB, 1060), 1060);
  const { result: overtakenWin } = evaluateConsensus(overtaken, 1070);
  assert.equal(overtakenWin.consensusReached, true);
  assert.equal(overtakenWin.winningHash, hashB);
  assert.deepEqual(overtakenWin.agreeingNodes, [agentC, agentD, agentE]);
});

test('expired proposal below minNodes refunds client even when commitments meet lower quorumThreshold', () => {
  let proposal = createConsensusProposal({
    proposalId: 'prop-under-min-nodes',
    clientAddress: client,
    rewardPoolWei: 400_000n,
    quorumThreshold: 2,
    minNodes: 3,
    maxNodes: 4,
    durationSeconds: 100,
    currentTimestamp: 1000,
  });

  proposal = submitAgentCommitment(proposal, makeCommitment(agentA, hashA, 1010), 1010);
  proposal = submitAgentCommitment(proposal, makeCommitment(agentB, hashA, 1020), 1020);
  assert.equal(proposal.status, 'open');

  const { proposal: finalized, result } = evaluateConsensus(proposal, 1101);
  assert.equal(finalized.status, 'consensus_failed');
  assert.equal(result.consensusReached, false);
  assert.equal(result.clientRefundWei, 400_000n);

  // Finalized proposal owns its commitment snapshot
  proposal.commitments[0].computeUnits = 9999n;
  assert.equal(finalized.commitments[0].computeUnits, 100n);
});
