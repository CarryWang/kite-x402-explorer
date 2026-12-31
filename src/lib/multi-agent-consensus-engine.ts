/**
 * Multi-Agent Quorum Consensus & Verification Engine for Kite AI.
 *
 * Coordinates decentralized, redundant AI agent execution across independent nodes.
 * Aggregates signed output hashes, establishes M-of-N Byzantine quorum, and distributes
 * conditional x402 micropayments to consensus-aligned compute providers.
 */

export type ConsensusStatus =
  | 'open'
  | 'evaluating'
  | 'consensus_reached'
  | 'consensus_failed'
  | 'expired';

const EVM_ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const BYTES32_PATTERN = /^0x[0-9a-fA-F]{64}$/;
const ZERO_BYTES32_PATTERN = /^0x0{64}$/i;

function isValidNonZeroAddress(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && EVM_ADDRESS_PATTERN.test(value) && !/^0x0{40}$/i.test(value);
}

function isValidResultHash(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && BYTES32_PATTERN.test(value) && !ZERO_BYTES32_PATTERN.test(value);
}

export interface AgentCommitment {
  agentAddress: `0x${string}`;
  resultHash: `0x${string}`;
  signature: string;
  computeUnits: bigint;
  submittedAt: number;
}

export interface ConsensusProposal {
  proposalId: string;
  clientAddress: `0x${string}`;
  rewardPoolWei: bigint;
  quorumThreshold: number;
  minNodes: number;
  maxNodes: number;
  deadlineTimestamp: number;
  createdAt: number;
  status: ConsensusStatus;
  commitments: AgentCommitment[];
  winningHash?: `0x${string}`;
}

export interface ConsensusResult {
  proposalId: string;
  consensusReached: boolean;
  winningHash?: `0x${string}`;
  agreeingNodes: `0x${string}`[];
  dissentingNodes: `0x${string}`[];
  payouts: Record<`0x${string}`, bigint>;
  clientRefundWei: bigint;
  evaluatedAt: number;
}

export interface CreateProposalParams {
  proposalId: string;
  clientAddress: `0x${string}`;
  rewardPoolWei: bigint;
  quorumThreshold: number;
  minNodes: number;
  maxNodes: number;
  durationSeconds: number;
  currentTimestamp?: number;
}

function isTimestamp(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/**
 * Creates and initializes a new Multi-Agent Consensus proposal.
 */
export function createConsensusProposal(params: CreateProposalParams): ConsensusProposal {
  const {
    proposalId,
    clientAddress,
    rewardPoolWei,
    quorumThreshold,
    minNodes,
    maxNodes,
    durationSeconds,
    currentTimestamp = Math.floor(Date.now() / 1000),
  } = params;

  if (!proposalId || proposalId.trim().length === 0) {
    throw new Error('Proposal ID must not be empty');
  }

  if (!isValidNonZeroAddress(clientAddress)) {
    throw new Error('Valid client EVM address required');
  }

  if (typeof rewardPoolWei !== 'bigint' || rewardPoolWei <= 0n) {
    throw new Error('Reward pool must be strictly positive');
  }

  if (!Number.isSafeInteger(minNodes) || !Number.isSafeInteger(maxNodes) || minNodes <= 0 || maxNodes < minNodes) {
    throw new Error('Invalid node bounds: minNodes must be >= 1 and maxNodes >= minNodes');
  }

  if (!Number.isSafeInteger(quorumThreshold) || quorumThreshold <= 0 || quorumThreshold > maxNodes) {
    throw new Error('Quorum threshold must be between 1 and maxNodes');
  }

  if (!isTimestamp(durationSeconds) || durationSeconds <= 0) {
    throw new Error('Duration must be positive');
  }

  if (!isTimestamp(currentTimestamp) || !Number.isSafeInteger(currentTimestamp + durationSeconds)) {
    throw new Error('Invalid proposal timestamp or deadline');
  }

  return {
    proposalId,
    clientAddress,
    rewardPoolWei,
    quorumThreshold,
    minNodes,
    maxNodes,
    deadlineTimestamp: currentTimestamp + durationSeconds,
    createdAt: currentTimestamp,
    status: 'open',
    commitments: [],
  };
}

/**
 * Registers an autonomous agent commitment to a consensus proposal.
 */
export function submitAgentCommitment(
  proposal: ConsensusProposal,
  commitment: AgentCommitment,
  currentTimestamp: number = Math.floor(Date.now() / 1000)
): ConsensusProposal {
  if (!commitment || typeof commitment !== 'object' || Array.isArray(commitment)) {
    throw new Error('Agent commitment must be an object');
  }
  if (proposal.status !== 'open' && proposal.status !== 'evaluating') {
    throw new Error(`Cannot submit commitment: proposal is in '${proposal.status}' state`);
  }

  if (!isTimestamp(currentTimestamp)) {
    throw new Error('Invalid commitment timestamp');
  }

  if (currentTimestamp > proposal.deadlineTimestamp) {
    throw new Error('Consensus proposal deadline has expired');
  }

  if (proposal.commitments.length >= proposal.maxNodes) {
    throw new Error(`Maximum node participation limit (${proposal.maxNodes}) reached`);
  }

  if (!isValidNonZeroAddress(commitment.agentAddress)) {
    throw new Error('Invalid agent EVM address');
  }

  if (!isValidResultHash(commitment.resultHash)) {
    throw new Error('Invalid cryptographic result hash');
  }

  if (!isTimestamp(commitment.submittedAt)) {
    throw new Error('Invalid commitment submission timestamp');
  }

  if (typeof commitment.signature !== 'string' || commitment.signature.trim().length === 0) {
    throw new Error('Agent cryptographic signature required');
  }

  if (typeof commitment.computeUnits !== 'bigint' || commitment.computeUnits <= 0n) {
    throw new Error('Compute units must be positive');
  }

  const existing = proposal.commitments.find(
    (c) => c.agentAddress.toLowerCase() === commitment.agentAddress.toLowerCase()
  );
  if (existing) {
    throw new Error(`Agent ${commitment.agentAddress} has already committed to this proposal`);
  }

  if (!Number.isSafeInteger(proposal.createdAt) || proposal.createdAt < 0) {
    throw new Error('Invalid proposal creation timestamp');
  }

  if (!Number.isSafeInteger(currentTimestamp) || currentTimestamp < proposal.createdAt) {
    throw new Error('Commitment timestamp precedes proposal creation');
  }

  // 每次转换拥有自己的投票记录，旧快照或提交方后续修改不能重写已接收的票和权重。
  const updatedCommitments = [...proposal.commitments, commitment].map((entry) => ({ ...entry }));
  const newStatus: ConsensusStatus =
    updatedCommitments.length >= proposal.minNodes ? 'evaluating' : 'open';

  return {
    ...proposal,
    status: newStatus,
    commitments: updatedCommitments,
  };
}

/**
 * Evaluates quorum consensus across all submitted commitments, allocates micropayments,
 * and penalizes dissenting/faulty compute nodes.
 */
export function evaluateConsensus(
  proposal: ConsensusProposal,
  currentTimestamp: number = Math.floor(Date.now() / 1000)
): { proposal: ConsensusProposal; result: ConsensusResult } {
  if (proposal.status === 'consensus_reached' || proposal.status === 'consensus_failed') {
    throw new Error(`Proposal has already been finalized with status '${proposal.status}'`);
  }

  if (!isTimestamp(currentTimestamp) || !isTimestamp(proposal.deadlineTimestamp)) {
    throw new Error('Invalid evaluation timestamp or deadline');
  }

  const isExpired = currentTimestamp > proposal.deadlineTimestamp;
  const isFull = proposal.commitments.length >= proposal.maxNodes;

  if (!Number.isSafeInteger(proposal.createdAt) || proposal.createdAt < 0) {
    throw new Error('Invalid evaluation timestamp or deadline');
  }

  if (!Number.isSafeInteger(currentTimestamp) || currentTimestamp < proposal.createdAt) {
    throw new Error('Evaluation timestamp precedes proposal creation');
  }

  if (proposal.commitments.length < proposal.minNodes && !isExpired) {
    throw new Error(
      `Insufficient nodes for evaluation: ${proposal.commitments.length}/${proposal.minNodes} commitments received`
    );
  }

  // Group commitments by resultHash
  const votes = new Map<`0x${string}`, AgentCommitment[]>();
  for (const c of proposal.commitments) {
    // 十六进制大小写不改变承诺字节，不能将同一结果拆成不同选票。
    const hash = c.resultHash.toLowerCase() as `0x${string}`;
    const list = votes.get(hash) ?? [];
    list.push({ ...c });
    votes.set(hash, list);
  }

  // Require an unambiguous majority that meets minNodes and cannot be tied or overtaken
  // by remaining open node slots before the proposal deadline.
  const rankedGroups = [...votes.values()].sort((a, b) => b.length - a.length);
  const leadingList = rankedGroups[0] ?? [];
  const runnerUpCount = rankedGroups[1]?.length ?? 0;
  const remainingCapacity = isExpired
    ? 0
    : Math.max(0, proposal.maxNodes - proposal.commitments.length);

  const hasUnambiguousQuorum =
    proposal.commitments.length >= proposal.minNodes &&
    leadingList.length >= proposal.quorumThreshold &&
    leadingList.length > runnerUpCount + remainingCapacity;

  // 返回值保留首个获胜承诺的原编码，只将分组和比较按相同字节处理。
  const winningHash = hasUnambiguousQuorum ? leadingList[0].resultHash : undefined;
  const winningList = hasUnambiguousQuorum ? leadingList : [];

  const payouts: Record<`0x${string}`, bigint> = {};

  if (winningHash && winningList.length >= proposal.quorumThreshold) {
    const agreeingNodes = winningList.map((c) => c.agentAddress);
    const dissentingNodes = proposal.commitments
      .filter((c) => c.resultHash.toLowerCase() !== winningHash.toLowerCase())
      .map((c) => c.agentAddress);

    // Compute total compute units among agreeing nodes for weighted distribution
    const totalAgreeingCompute = winningList.reduce(
      (acc, c) => acc + c.computeUnits,
      0n
    );

    let allocatedTotal = 0n;
    for (let i = 0; i < winningList.length; i++) {
      const c = winningList[i];
      if (i === winningList.length - 1) {
        // Last node absorbs rounding residue so exact rewardPoolWei is distributed
        payouts[c.agentAddress] = proposal.rewardPoolWei - allocatedTotal;
      } else {
        const share = (proposal.rewardPoolWei * c.computeUnits) / totalAgreeingCompute;
        payouts[c.agentAddress] = share;
        allocatedTotal += share;
      }
    }

    // Dissenting nodes get 0
    for (const d of dissentingNodes) {
      payouts[d] = 0n;
    }

    const updatedProposal: ConsensusProposal = {
      ...proposal,
      status: 'consensus_reached',
      commitments: proposal.commitments.map((entry) => ({ ...entry })),
      winningHash,
    };

    return {
      proposal: updatedProposal,
      result: {
        proposalId: proposal.proposalId,
        consensusReached: true,
        winningHash,
        agreeingNodes,
        dissentingNodes,
        payouts,
        clientRefundWei: 0n,
        evaluatedAt: currentTimestamp,
      },
    };
  }

  // Quorum was NOT reached
  // Can only finalize as failure if expired or all maxNodes committed
  if (isExpired || isFull) {
    const updatedProposal: ConsensusProposal = {
      ...proposal,
      status: 'consensus_failed',
      commitments: proposal.commitments.map((entry) => ({ ...entry })),
    };

    return {
      proposal: updatedProposal,
      result: {
        proposalId: proposal.proposalId,
        consensusReached: false,
        agreeingNodes: [],
        dissentingNodes: proposal.commitments.map((c) => c.agentAddress),
        payouts: {},
        clientRefundWei: proposal.rewardPoolWei,
        evaluatedAt: currentTimestamp,
      },
    };
  }

  // Quorum not yet reached, but deadline has not passed and more nodes can still join
  throw new Error('Consensus not yet reached; waiting for additional nodes or expiration');
}


