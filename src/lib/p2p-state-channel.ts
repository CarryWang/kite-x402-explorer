import { isAddress, keccak256, stringToHex } from 'viem';

export type ChannelStatus = 'open' | 'closing' | 'settled' | 'disputed';

export interface StateChannelConfig {
  channelId: string;
  sender: `0x${string}`;
  receiver: `0x${string}`;
  depositAmountWei: bigint;
  settledAmountWei: bigint;
  currentNonce: bigint;
  challengePeriodSeconds: number;
  closingDeadline?: number;
  status: ChannelStatus;
  createdAt: number;
}

export interface ChannelStateUpdate {
  channelId: string;
  nonce: bigint;
  transferredAmountWei: bigint;
  timestamp: number;
  digest: `0x${string}`;
}

export interface ChannelCloseProof {
  channelId: string;
  finalNonce: bigint;
  finalTransferredWei: bigint;
  refundToSenderWei: bigint;
  paymentToReceiverWei: bigint;
  stateDigest: `0x${string}`;
}

export const DEFAULT_CHALLENGE_PERIOD_SECONDS = 86400; // 24 hours

function requireSafeTimestamp(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`Invalid channel ${label}: ${value}`);
  }
}

function requireChallengePeriod(seconds: number): void {
  if (!Number.isSafeInteger(seconds) || seconds < 0) {
    throw new Error(`Invalid channel challenge period: ${seconds}`);
  }
}

/**
 * Derives a deterministic state channel identifier.
 */
export function deriveChannelId(
  sender: `0x${string}`,
  receiver: `0x${string}`,
  nonce: bigint,
  timestamp: number,
): string {
  const hash = keccak256(
    stringToHex(`channel:${sender.toLowerCase()}:${receiver.toLowerCase()}:${nonce}:${timestamp}`),
  );
  return `channel-${hash.slice(2, 14)}`;
}

/**
 * Derives a cryptographic commitment digest for an off-chain state update.
 */
export function computeStateDigest(channelId: string, nonce: bigint, transferredWei: bigint): `0x${string}` {
  return keccak256(stringToHex(`update:${channelId}:${nonce}:${transferredWei}`));
}

const ZERO_ADDRESS_PATTERN = /^0x0{40}$/i;

function isNonZeroAddress(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && isAddress(value) && !ZERO_ADDRESS_PATTERN.test(value);
}

/**
 * Opens a new bilateral off-chain micropayment state channel.
 */
export function openStateChannel(params: {
  sender: `0x${string}`;
  receiver: `0x${string}`;
  depositAmountWei: bigint;
  challengePeriodSeconds?: number;
  nonce?: bigint;
  timestamp?: number;
}, verifyFunding?: (params: { sender: `0x${string}`; receiver: `0x${string}`; depositAmountWei: bigint }) => boolean): StateChannelConfig {
  // 先固定本次资金参数，回调及原对象的修改不能改变已核验的抵押额。
  params = { ...params };
  if (!isNonZeroAddress(params.sender)) {
    throw new Error(`Invalid sender address: ${params.sender}`);
  }
  if (!isNonZeroAddress(params.receiver)) {
    throw new Error(`Invalid receiver address: ${params.receiver}`);
  }
  if (params.sender.toLowerCase() === params.receiver.toLowerCase()) {
    throw new Error('Sender and receiver addresses must be distinct');
  }
  if (typeof params.depositAmountWei !== 'bigint' || params.depositAmountWei <= 0n) {
    throw new Error('Deposit amount must be positive');
  }

  const createdAt = params.timestamp ?? Date.now();
  const challengePeriodSeconds = params.challengePeriodSeconds ?? DEFAULT_CHALLENGE_PERIOD_SECONDS;
  requireSafeTimestamp(createdAt, 'timestamp');
  requireChallengePeriod(challengePeriodSeconds);

  if (verifyFunding?.({ ...params }) !== true) {
    throw new Error('Verified channel funding required');
  }

  const nonce = params.nonce ?? 1n;
  const channelId = deriveChannelId(params.sender, params.receiver, nonce, createdAt);

  return {
    channelId,
    sender: params.sender,
    receiver: params.receiver,
    depositAmountWei: params.depositAmountWei,
    settledAmountWei: 0n,
    currentNonce: 0n,
    challengePeriodSeconds,
    status: 'open',
    createdAt,
  };
}

/**
 * Formulates and verifies a monotonic off-chain state update.
 */
export function updateChannelState(
  channel: StateChannelConfig,
  transferredAmountWei: bigint,
  timestamp: number = Date.now(),
): { channel: StateChannelConfig; update: ChannelStateUpdate } {
  if (typeof transferredAmountWei !== 'bigint') {
    throw new Error('Transferred amount must be a bigint');
  }
  if (channel.status !== 'open') {
    throw new Error(`Cannot update channel in status: ${channel.status}`);
  }
  if (timestamp < channel.createdAt) {
    throw new Error('Update timestamp cannot precede channel creation');
  }
  if (transferredAmountWei <= channel.settledAmountWei) {
    throw new Error('Transferred amount must be monotonically increasing');
  }
  if (transferredAmountWei > channel.depositAmountWei) {
    throw new Error(`Transferred amount exceeds channel deposit capacity (${transferredAmountWei} > ${channel.depositAmountWei})`);
  }
  requireSafeTimestamp(timestamp, 'update timestamp');

  const nextNonce = channel.currentNonce + 1n;
  const digest = computeStateDigest(channel.channelId, nextNonce, transferredAmountWei);

  const updatedChannel: StateChannelConfig = {
    ...channel,
    currentNonce: nextNonce,
    settledAmountWei: transferredAmountWei,
  };

  const update: ChannelStateUpdate = {
    channelId: channel.channelId,
    nonce: nextNonce,
    transferredAmountWei,
    timestamp,
    digest,
  };

  return { channel: updatedChannel, update };
}

/**
 * Generates a definitive closing settlement proof for the state channel.
 */
export function generateCloseProof(
  channel: StateChannelConfig,
  finalUpdate: ChannelStateUpdate,
  verifyState?: (channel: StateChannelConfig, update: ChannelStateUpdate) => boolean,
): ChannelCloseProof {
  if (channel.status !== 'open' && channel.status !== 'closing') {
    throw new Error(`Cannot generate close proof for channel in status: ${channel.status}`);
  }
  // 关闭证明按同一份状态生成；验证器接收独立副本，不能改写最终付款或退款。
  channel = { ...channel };
  finalUpdate = { ...finalUpdate };
  if (typeof finalUpdate.transferredAmountWei !== 'bigint' || typeof finalUpdate.nonce !== 'bigint') {
    throw new Error('Invalid channel state update');
  }
  if (finalUpdate.channelId !== channel.channelId) {
    throw new Error('Update channel ID mismatch');
  }
  if (!Number.isSafeInteger(finalUpdate.timestamp) || finalUpdate.timestamp < channel.createdAt) {
    throw new Error('Invalid channel state update timestamp');
  }
  if (finalUpdate.transferredAmountWei > channel.depositAmountWei) {
    throw new Error('Update exceeds total channel collateral');
  }
  if (finalUpdate.transferredAmountWei < 0n || finalUpdate.nonce !== channel.currentNonce || finalUpdate.transferredAmountWei !== channel.settledAmountWei || finalUpdate.digest !== computeStateDigest(channel.channelId, finalUpdate.nonce, finalUpdate.transferredAmountWei)) {
    throw new Error('Invalid channel state update');
  }
  if (verifyState?.({ ...channel }, { ...finalUpdate }) !== true) {
    throw new Error('Verified signed channel state required');
  }

  const paymentToReceiverWei = finalUpdate.transferredAmountWei;
  const refundToSenderWei = channel.depositAmountWei - paymentToReceiverWei;

  return {
    channelId: channel.channelId,
    finalNonce: finalUpdate.nonce,
    finalTransferredWei: paymentToReceiverWei,
    refundToSenderWei,
    paymentToReceiverWei,
    stateDigest: finalUpdate.digest,
  };
}

/**
 * Initiates the challenge closure sequence.
 */
export function initiateChannelClose(
  channel: StateChannelConfig,
  timestamp: number = Date.now(),
): StateChannelConfig {
  if (timestamp < channel.createdAt) {
    throw new Error('Closing timestamp cannot precede channel creation');
  }
  if (channel.status !== 'open') {
    throw new Error(`Cannot close channel in state: ${channel.status}`);
  }
  requireSafeTimestamp(timestamp, 'closing timestamp');
  requireChallengePeriod(channel.challengePeriodSeconds);
  const closingDeadline = timestamp + channel.challengePeriodSeconds * 1000;
  if (!Number.isSafeInteger(closingDeadline)) {
    throw new Error('Channel closing deadline exceeds safe timestamp range');
  }

  return {
    ...channel,
    status: 'closing',
    closingDeadline,
  };
}
