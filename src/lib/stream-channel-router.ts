/**
 * Stream Channel Router & Off-Chain Micropayment Settlement Engine for Kite Chain.
 *
 * Facilitates sub-millisecond AI agent streaming requests (LLM generation, telemetry feeds)
 * through cumulative off-chain micro-tickets with periodic EIP-3009 checkpoint settlement.
 */

export interface MicroTicket {
  channelId: string;
  sequenceNonce: number;
  payer: `0x${string}`;
  recipient: `0x${string}`;
  chunkCostWei: bigint;
  cumulativeWei: bigint;
  issuedAt: number;
}

export interface StreamChannelState {
  channelId: string;
  payer: `0x${string}`;
  recipient: `0x${string}`;
  currentNonce: number;
  totalCumulativeWei: bigint;
  settledCumulativeWei: bigint;
  maxChannelCapacityWei: bigint;
  settlementThresholdWei: bigint;
  lastSettledAt: number;
  isOpen: boolean;
}

export interface CheckpointSettlement {
  channelId: string;
  finalNonce: number;
  totalSettledWei: bigint;
  settlementTriggerReason: 'threshold_exceeded' | 'capacity_reached' | 'channel_close';
  timestamp: string;
}

function isValidChannelParty(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value) && !/^0x0{40}$/i.test(value);
}

/**
 * Initializes a new high-frequency streaming micropayment channel.
 */
export function openStreamChannel(
  channelId: string,
  payer: `0x${string}`,
  recipient: `0x${string}`,
  capacityWei: bigint,
  thresholdWei?: bigint
): StreamChannelState {
  if (typeof capacityWei !== 'bigint') {
    throw new Error('Channel capacity must be a positive bigint');
  }
  if (capacityWei <= 0n) {
    throw new Error('Channel capacity must be positive');
  }
  if (thresholdWei !== undefined && typeof thresholdWei !== 'bigint') {
    throw new Error('Settlement threshold must be a positive bigint');
  }
  // 1 单位容量时 capacityWei / 2n 会截断为 0，默认阈值至少为 1 才可触发结算。
  const defaultThresholdWei = capacityWei / 2n > 0n ? capacityWei / 2n : 1n;
  const threshold = thresholdWei ?? defaultThresholdWei;
  if (threshold <= 0n || threshold > capacityWei) {
    throw new Error('Settlement threshold must be positive and within channel capacity');
  }
  if (typeof channelId !== 'string' || channelId.trim() === '') {
    throw new Error('Channel ID must be a non-empty string');
  }
  if (!isValidChannelParty(payer) || !isValidChannelParty(recipient)) {
    throw new Error('Channel payer and recipient must be valid nonzero EVM addresses');
  }
  if (payer.toLowerCase() === recipient.toLowerCase()) {
    throw new Error('Channel payer and recipient must be different addresses');
  }
  return {
    channelId,
    payer,
    recipient,
    currentNonce: 0,
    totalCumulativeWei: 0n,
    settledCumulativeWei: 0n,
    maxChannelCapacityWei: capacityWei,
    settlementThresholdWei: threshold,
    lastSettledAt: Date.now(),
    isOpen: true,
  };
}

/**
 * Issues the next cumulative micro-ticket for an active streaming chunk.
 */
export function allocateStreamTicket(
  channel: StreamChannelState,
  chunkCostWei: bigint
): { channel: StreamChannelState; ticket: MicroTicket } {
  if (typeof chunkCostWei !== 'bigint') {
    throw new Error('Ticket cost must be a positive bigint');
  }
  if (chunkCostWei <= 0n) {
    throw new Error('Ticket cost must be positive');
  }
  if (!channel.isOpen) {
    throw new Error(`Cannot allocate ticket on closed stream channel ${channel.channelId}`);
  }
  const state = channel as StreamChannelState & { settledCumulativeWei?: unknown };
  const settledCumulativeWei = state.settledCumulativeWei;
  if (!Number.isSafeInteger(channel.currentNonce) || channel.currentNonce < 0 ||
      typeof channel.maxChannelCapacityWei !== 'bigint' || channel.maxChannelCapacityWei <= 0n ||
      typeof channel.settlementThresholdWei !== 'bigint' || channel.settlementThresholdWei <= 0n ||
      channel.settlementThresholdWei > channel.maxChannelCapacityWei ||
      typeof channel.totalCumulativeWei !== 'bigint' || channel.totalCumulativeWei < 0n ||
      channel.totalCumulativeWei > channel.maxChannelCapacityWei ||
      (settledCumulativeWei !== undefined &&
        (typeof settledCumulativeWei !== 'bigint' || settledCumulativeWei < 0n ||
          settledCumulativeWei > channel.totalCumulativeWei))) {
    throw new Error('Invalid stream channel accounting state');
  }
  if (channel.currentNonce >= Number.MAX_SAFE_INTEGER) {
    throw new Error('Stream ticket nonce exceeds the supported range');
  }

  const newNonce = channel.currentNonce + 1;
  const newCumulativeWei = channel.totalCumulativeWei + chunkCostWei;

  if (newCumulativeWei > channel.maxChannelCapacityWei) {
    throw new Error(
      `Channel capacity exceeded: requested ${newCumulativeWei.toString()} wei > capacity ${channel.maxChannelCapacityWei.toString()} wei`
    );
  }

  const updatedChannel: StreamChannelState = {
    ...channel,
    currentNonce: newNonce,
    totalCumulativeWei: newCumulativeWei,
  };

  const ticket: MicroTicket = {
    channelId: channel.channelId,
    sequenceNonce: newNonce,
    payer: channel.payer,
    recipient: channel.recipient,
    chunkCostWei,
    cumulativeWei: newCumulativeWei,
    issuedAt: Date.now(),
  };

  return { channel: updatedChannel, ticket };
}

function hasValidChannelAccounting(channel: StreamChannelState): boolean {
  return (
    typeof channel.maxChannelCapacityWei === 'bigint' &&
    typeof channel.settlementThresholdWei === 'bigint' &&
    typeof channel.settledCumulativeWei === 'bigint' &&
    typeof channel.totalCumulativeWei === 'bigint' &&
    channel.maxChannelCapacityWei > 0n &&
    channel.settlementThresholdWei > 0n &&
    channel.settlementThresholdWei <= channel.maxChannelCapacityWei &&
    channel.settledCumulativeWei >= 0n &&
    channel.totalCumulativeWei >= channel.settledCumulativeWei &&
    channel.totalCumulativeWei <= channel.maxChannelCapacityWei
  );
}

/**
 * Checks whether the stream channel has reached its checkpoint settlement criteria.
 */
export function shouldTriggerCheckpoint(channel: StreamChannelState): boolean {
  if (!channel.isOpen || !hasValidChannelAccounting(channel)) return false;
  // 只有存在未结算累计额且达到阈值（或已触达通道总容量上限）时才触发下一次 checkpoint，
  // 避免已结算金额反复触发，同时防止剩余容量低于阈值时尾款被卡死。
  const unsettledWei = channel.totalCumulativeWei - channel.settledCumulativeWei;
  if (unsettledWei <= 0n) return false;
  return (
    unsettledWei >= channel.settlementThresholdWei ||
    channel.totalCumulativeWei >= channel.maxChannelCapacityWei
  );
}

/**
 * Generates the checkpoint settlement digest to trigger an on-chain EIP-3009 transfer.
 */
export function closeOrSettleChannel(
  channel: StreamChannelState,
  isFullClose: boolean = false
): { channel: StreamChannelState; settlement: CheckpointSettlement } {
  // 完全关闭是终态，不能通过默认 checkpoint 参数重新打开同一通道。
  if (!channel.isOpen) throw new Error('Cannot settle a closed stream channel');
  if (!hasValidChannelAccounting(channel)) {
    throw new Error('Invalid stream channel accounting state');
  }
  if (!isFullClose && !shouldTriggerCheckpoint(channel)) {
    throw new Error('Stream channel has not reached checkpoint settlement criteria');
  }
  const reason: CheckpointSettlement['settlementTriggerReason'] = isFullClose
    ? 'channel_close'
    : channel.totalCumulativeWei >= channel.maxChannelCapacityWei
      ? 'capacity_reached'
      : 'threshold_exceeded';

  const settlement: CheckpointSettlement = {
    channelId: channel.channelId,
    finalNonce: channel.currentNonce,
    totalSettledWei: channel.totalCumulativeWei,
    settlementTriggerReason: reason,
    timestamp: new Date().toISOString(),
  };

  const updatedChannel: StreamChannelState = {
    ...channel,
    // 结算不重置 lifetime 累计额：后续 ticket 的 cumulativeWei 保持单调，
    // 且整个通道生命周期内的总支出仍受 maxChannelCapacityWei 限制。
    settledCumulativeWei: channel.totalCumulativeWei,
    lastSettledAt: Date.now(),
    isOpen: !isFullClose,
  };

  return { channel: updatedChannel, settlement };
}
