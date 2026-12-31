import { isAddress, keccak256, stringToHex } from 'viem';

export type EscrowStatus = 'funded' | 'released' | 'disputed' | 'resolved' | 'refunded';
export type VoteVerdict = 'release_to_provider' | 'refund_to_buyer';

const HASH_PATTERN = /^0x[0-9a-fA-F]{64}$/;
const VOTE_VERDICTS: readonly VoteVerdict[] = ['release_to_provider', 'refund_to_buyer'];

function assertBytes32(value: unknown, label: string): void {
  if (typeof value !== 'string' || !HASH_PATTERN.test(value)) {
    throw new Error(`${label} must be a 32-byte hex value`);
  }
}

export interface EscrowContract {
  escrowId: string;
  buyer: `0x${string}`;
  provider: `0x${string}`;
  arbiters: `0x${string}`[];
  thresholdVotes: number;
  escrowAmountWei: bigint;
  taskSpecHash: `0x${string}`;
  timeoutDeadline: number;
  status: EscrowStatus;
  createdAt: number;
}

export interface DisputeRecord {
  disputeId: string;
  escrowId: string;
  initiator: `0x${string}`;
  disputeReason: string;
  evidenceHash: `0x${string}`;
  votes: Map<string, VoteVerdict>;
  resolvedVerdict?: VoteVerdict;
  createdAt: number;
}

/**
 * Derives a deterministic escrow identifier.
 */
export function deriveEscrowId(
  buyer: `0x${string}`,
  provider: `0x${string}`,
  taskSpecHash: `0x${string}`,
  timestamp: number,
): string {
  const hash = keccak256(
    stringToHex(`escrow:${buyer.toLowerCase()}:${provider.toLowerCase()}:${taskSpecHash}:${timestamp}`),
  );
  return `escrow-${hash.slice(2, 14)}`;
}

const ZERO_ADDRESS_PATTERN = /^0x0{40}$/i;

function isNonZeroAddress(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && isAddress(value, { strict: false }) && !ZERO_ADDRESS_PATTERN.test(value);
}

/**
 * Creates a new arbitrated milestone escrow for multi-agent tasks.
 */
export function createEscrowContract(params: {
  buyer: `0x${string}`;
  provider: `0x${string}`;
  arbiters: `0x${string}`[];
  thresholdVotes?: number;
  escrowAmountWei: bigint;
  taskSpecHash: `0x${string}`;
  timeoutSeconds?: number;
  timestamp?: number;
}, verifyFunding?: (params: { buyer: `0x${string}`; escrowAmountWei: bigint; taskSpecHash: `0x${string}` }) => boolean): EscrowContract {
  // 安装条款与验证输入分别持有副本，外部数组不能改写已入金仲裁规则。
  params = { ...params, arbiters: [...params.arbiters] };
  if (!isNonZeroAddress(params.buyer)) {
    throw new Error(`Invalid buyer address: ${params.buyer}`);
  }
  if (!isNonZeroAddress(params.provider)) {
    throw new Error(`Invalid provider address: ${params.provider}`);
  }
  if (params.arbiters.length === 0) {
    throw new Error('At least one arbiter must be specified');
  }
  for (const arb of params.arbiters) {
    if (!isNonZeroAddress(arb)) {
      throw new Error(`Invalid arbiter address: ${arb}`);
    }
  }
  if (new Set(params.arbiters.map((arb) => arb.toLowerCase())).size !== params.arbiters.length) {
    throw new Error('Duplicate arbiters are not allowed');
  }
  if (typeof params.escrowAmountWei !== 'bigint' || params.escrowAmountWei <= 0n) {
    throw new Error('Escrow amount must be a positive bigint');
  }
  assertBytes32(params.taskSpecHash, 'Task spec hash');

  const threshold = params.thresholdVotes ?? Math.floor(params.arbiters.length / 2) + 1;
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > params.arbiters.length) {
    throw new Error(`Invalid threshold votes: ${threshold} for ${params.arbiters.length} arbiters`);
  }

  const createdAt = params.timestamp ?? Date.now();
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) {
    throw new RangeError('Escrow creation timestamp must be a non-negative safe integer');
  }
  const timeout = params.timeoutSeconds ?? 86400 * 3; // 3 days default
  if (!Number.isSafeInteger(timeout) || timeout <= 0) {
    throw new RangeError('Escrow timeout must be a positive safe integer of seconds');
  }
  const timeoutDeadline = createdAt + timeout * 1000;
  if (!Number.isSafeInteger(timeoutDeadline)) {
    throw new RangeError('Escrow timeout deadline must be a safe integer');
  }

  const fundingInput = { ...params, arbiters: [...params.arbiters] };
  if (verifyFunding?.(fundingInput) !== true) {
    throw new Error('Verified escrow funding required');
  }
  const escrowId = deriveEscrowId(params.buyer, params.provider, params.taskSpecHash, createdAt);

  return {
    escrowId,
    buyer: params.buyer,
    provider: params.provider,
    arbiters: params.arbiters,
    thresholdVotes: threshold,
    escrowAmountWei: params.escrowAmountWei,
    taskSpecHash: params.taskSpecHash,
    timeoutDeadline,
    status: 'funded',
    createdAt,
  };
}

/**
 * Initiates a formal dispute when buyer or provider fails to agree on task deliverables.
 */
export function openEscrowDispute(
  escrow: EscrowContract,
  params: {
    initiator: `0x${string}`;
    disputeReason: string;
    evidenceHash: `0x${string}`;
    timestamp?: number;
  },
  verifyInitiator?: (escrow: EscrowContract, initiator: `0x${string}`) => boolean,
): { escrow: EscrowContract; dispute: DisputeRecord } {
  const escrowSnapshot: EscrowContract = { ...escrow, arbiters: [...escrow.arbiters] };
  params = { ...params };
  if (escrowSnapshot.status !== 'funded') {
    throw new Error(`Cannot dispute escrow in status: ${escrowSnapshot.status}`);
  }
  if (typeof params.disputeReason !== 'string' || params.disputeReason.trim().length === 0) {
    throw new Error('Dispute reason must not be empty');
  }
  assertBytes32(params.evidenceHash, 'Evidence hash');
  const initiatorKey = typeof params.initiator === 'string' ? params.initiator.toLowerCase() : '';
  const isParty =
    escrowSnapshot.buyer.toLowerCase() === initiatorKey ||
    escrowSnapshot.provider.toLowerCase() === initiatorKey;

  if (!isParty) {
    throw new Error('Only buyer or provider can initiate an escrow dispute');
  }

  const now = params.timestamp ?? Date.now();
  if (!Number.isSafeInteger(now) || now < 0) {
    throw new RangeError('Dispute timestamp must be a non-negative safe integer');
  }
  if (now < escrowSnapshot.createdAt) {
    throw new RangeError('Dispute timestamp cannot precede escrow creation');
  }
  if (verifyInitiator?.({ ...escrowSnapshot, arbiters: [...escrowSnapshot.arbiters] }, params.initiator) !== true) {
    throw new Error('Verified dispute initiator required');
  }

  const disputeId = `disp-${keccak256(stringToHex(`dispute:${escrowSnapshot.escrowId}:${now}`)).slice(2, 14)}`;

  const dispute: DisputeRecord = {
    disputeId,
    escrowId: escrowSnapshot.escrowId,
    initiator: params.initiator,
    disputeReason: params.disputeReason,
    evidenceHash: params.evidenceHash,
    votes: new Map(),
    createdAt: now,
  };

  const updatedEscrow: EscrowContract = {
    ...escrowSnapshot,
    arbiters: [...escrowSnapshot.arbiters],
    status: 'disputed',
  };

  return { escrow: updatedEscrow, dispute };
}

/**
 * Casts a vote from an authorized arbiter agent.
 */
export function castArbitrationVote(
  escrow: EscrowContract,
  dispute: DisputeRecord,
  arbiter: `0x${string}`,
  verdict: VoteVerdict,
  verifyVote?: (escrow: EscrowContract, dispute: DisputeRecord, arbiter: `0x${string}`, verdict: VoteVerdict) => boolean,
): { dispute: DisputeRecord; resolution?: VoteVerdict } {
  const escrowSnapshot: EscrowContract = { ...escrow, arbiters: [...escrow.arbiters] };
  if (escrowSnapshot.status !== 'disputed') {
    throw new Error('Escrow is not in disputed state');
  }
  const arbiterKey = typeof arbiter === 'string' ? arbiter.toLowerCase() : '';
  const isAuthorized = arbiterKey.length > 0 && escrowSnapshot.arbiters.some((a) => a.toLowerCase() === arbiterKey);
  if (!isAuthorized) {
    throw new Error(`Address ${String(arbiter)} is not an authorized arbiter for this escrow`);
  }
  if (dispute.escrowId !== escrowSnapshot.escrowId || dispute.resolvedVerdict) {
    throw new Error('Dispute does not match escrow or is already resolved');
  }
  if (!VOTE_VERDICTS.includes(verdict)) {
    throw new Error(`Invalid arbitration verdict: ${String(verdict)}`);
  }
  if (dispute.votes.has(arbiterKey)) {
    throw new Error('Arbiter has already voted');
  }

  const priorVotes = new Map(dispute.votes);
  const disputeForVerify: DisputeRecord = {
    ...dispute,
    votes: new Map(priorVotes),
  };
  let verified = false;
  try {
    verified =
      verifyVote?.({ ...escrowSnapshot, arbiters: [...escrowSnapshot.arbiters] }, disputeForVerify, arbiter, verdict) ===
      true;
  } finally {
    if (!verified) {
      dispute.votes.clear();
      for (const [k, v] of priorVotes) dispute.votes.set(k, v);
      dispute.resolvedVerdict = undefined;
    }
  }
  if (!verified) {
    throw new Error('Verified arbiter vote required');
  }

  dispute.votes.clear();
  for (const [k, v] of priorVotes) dispute.votes.set(k, v);
  dispute.votes.set(arbiterKey, verdict);
  dispute.resolvedVerdict = undefined;

  // Check consensus count
  let releaseVotes = 0;
  let refundVotes = 0;

  for (const v of dispute.votes.values()) {
    if (v === 'release_to_provider') releaseVotes++;
    if (v === 'refund_to_buyer') refundVotes++;
  }

  let resolution: VoteVerdict | undefined;
  if (releaseVotes >= escrowSnapshot.thresholdVotes) {
    resolution = 'release_to_provider';
  } else if (refundVotes >= escrowSnapshot.thresholdVotes) {
    resolution = 'refund_to_buyer';
  }

  if (resolution) {
    dispute.resolvedVerdict = resolution;
  }

  return { dispute, resolution };
}
