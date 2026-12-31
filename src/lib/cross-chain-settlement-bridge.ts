import { isAddress, keccak256, stringToHex } from 'viem';

export type BridgeIntentStatus = 'pending' | 'attested' | 'settled' | 'refunded' | 'expired';

export interface CrossChainBridgeIntent {
  intentId: string;
  sourceChainId: number;
  sourceToken: `0x${string}`;
  sourceAmountWei: bigint;
  destinationChainId: number;
  destinationRecipient: `0x${string}`;
  minDestinationAmountWei: bigint;
  nonce: bigint;
  expiryTimestamp: number;
  status: BridgeIntentStatus;
  relayer?: `0x${string}`;
  destinationTxHash?: `0x${string}`;
  createdAt: number;
}

export interface BridgeRouteQuote {
  sourceChainId: number;
  destinationChainId: number;
  sourceAmountWei: bigint;
  estimatedOutputWei: bigint;
  bridgeFeeWei: bigint;
  estimatedLatencySeconds: number;
  feeBps: number;
}

export const KITE_MAINNET_CHAIN_ID = 2366;
export const KITE_TESTNET_CHAIN_ID = 2368;
export const DEFAULT_BRIDGE_FEE_BPS = 15; // 0.15% bridge fee
export const BPS_DENOMINATOR = 10_000;

const ZERO_ADDRESS_PATTERN = /^0x0{40}$/i;
const ZERO_TX_HASH_PATTERN = /^0x0{64}$/i;

function isValidNonZeroAddress(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && isAddress(value) && !ZERO_ADDRESS_PATTERN.test(value);
}

/**
 * Derives a deterministic unique ID for a cross-chain settlement intent.
 */
export function deriveBridgeIntentId(params: {
  sourceChainId: number;
  destinationChainId: number;
  destinationRecipient: `0x${string}`;
  nonce: bigint;
  createdAt: number;
  sourceToken?: `0x${string}`;
  sourceAmountWei?: bigint;
}): string {
  const hash = keccak256(
    stringToHex(
      `bridge:${params.sourceChainId}:${params.sourceToken?.toLowerCase() ?? ''}:${params.sourceAmountWei ?? ''}:${params.destinationChainId}:${params.destinationRecipient.toLowerCase()}:${params.nonce}:${params.createdAt}`,
    ),
  );
  return `intent-${hash.slice(2, 14)}`;
}

/**
 * Calculates a route quote for bridging liquidity into Kite Chain for x402 settlement.
 */
export function calculateBridgeRouteQuote(params: {
  sourceChainId: number;
  destinationChainId: number;
  sourceAmountWei: bigint;
  feeBps?: number;
}): BridgeRouteQuote {
  if (!Number.isSafeInteger(params.sourceChainId) || params.sourceChainId <= 0 ||
      !Number.isSafeInteger(params.destinationChainId) || params.destinationChainId <= 0) {
    throw new Error('Bridge chain IDs must be positive safe integers');
  }
  if (typeof params.sourceAmountWei !== 'bigint') {
    throw new Error('Source amount must be a positive bigint');
  }
  if (params.sourceAmountWei <= 0n) {
    throw new Error('Source amount must be positive');
  }

  const feeBps = params.feeBps ?? DEFAULT_BRIDGE_FEE_BPS;
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > BPS_DENOMINATOR) {
    throw new Error('Bridge fee bps must be between 0 and 10000');
  }
  const bridgeFeeWei = (params.sourceAmountWei * BigInt(feeBps)) / BigInt(BPS_DENOMINATOR);
  const estimatedOutputWei = params.sourceAmountWei - bridgeFeeWei;

  const estimatedLatencySeconds = params.sourceChainId === params.destinationChainId
    ? 2
    : 15; // Fast settlement relayer

  return {
    sourceChainId: params.sourceChainId,
    destinationChainId: params.destinationChainId,
    sourceAmountWei: params.sourceAmountWei,
    estimatedOutputWei,
    bridgeFeeWei,
    estimatedLatencySeconds,
    feeBps,
  };
}

/**
 * Constructs a cross-chain settlement intent for automated agent execution.
 */
export function createBridgeIntent(params: {
  sourceChainId: number;
  sourceToken: `0x${string}`;
  sourceAmountWei: bigint;
  destinationChainId?: number;
  destinationRecipient: `0x${string}`;
  slippageBps?: number;
  nonce?: bigint;
  ttlSeconds?: number;
  timestamp?: number;
}): CrossChainBridgeIntent {
  if (!isValidNonZeroAddress(params.sourceToken)) {
    throw new Error(`Invalid source token address: ${params.sourceToken}`);
  }
  if (!isValidNonZeroAddress(params.destinationRecipient)) {
    throw new Error(`Invalid recipient address: ${params.destinationRecipient}`);
  }
  if (typeof params.sourceAmountWei !== 'bigint') {
    throw new Error('Source amount must be a positive bigint');
  }
  if (params.sourceAmountWei <= 0n) {
    throw new Error('Source amount must be positive');
  }

  const destinationChainId = params.destinationChainId ?? KITE_TESTNET_CHAIN_ID;
  const createdAt = params.timestamp ?? Date.now();
  if (!Number.isSafeInteger(createdAt) || createdAt < 0) {
    throw new Error('Invalid bridge intent timestamp');
  }
  const nonce = params.nonce === undefined
    ? BigInt(`0x${Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')}`)
    : params.nonce;
  if (typeof nonce !== 'bigint' || nonce < 0n) {
    throw new Error('Bridge intent nonce must be a non-negative bigint');
  }
  const ttl = params.ttlSeconds ?? 1800; // 30 minutes
  if (!Number.isSafeInteger(ttl) || ttl <= 0) {
    throw new Error('Bridge intent TTL must be a positive safe integer');
  }
  const expiryTimestamp = createdAt + ttl * 1000;
  if (!Number.isSafeInteger(expiryTimestamp)) {
    throw new Error('Invalid bridge intent expiry timestamp');
  }

  const quote = calculateBridgeRouteQuote({
    sourceChainId: params.sourceChainId,
    destinationChainId,
    sourceAmountWei: params.sourceAmountWei,
  });

  const slippageBps = params.slippageBps ?? 50; // 0.5% max slippage
  if (!Number.isInteger(slippageBps) || slippageBps < 0 || slippageBps > BPS_DENOMINATOR) {
    throw new Error('Slippage bps must be between 0 and 10000');
  }
  const minDestinationAmountWei =
    (quote.estimatedOutputWei * BigInt(BPS_DENOMINATOR - slippageBps)) / BigInt(BPS_DENOMINATOR);

  const intentId = deriveBridgeIntentId({
    sourceChainId: params.sourceChainId,
    destinationChainId,
    destinationRecipient: params.destinationRecipient,
    nonce,
    createdAt,
    sourceToken: params.sourceToken,
    sourceAmountWei: params.sourceAmountWei,
  });

  return {
    intentId,
    sourceChainId: params.sourceChainId,
    sourceToken: params.sourceToken,
    sourceAmountWei: params.sourceAmountWei,
    destinationChainId,
    destinationRecipient: params.destinationRecipient,
    minDestinationAmountWei,
    nonce,
    expiryTimestamp,
    status: 'pending',
    createdAt,
  };
}

/**
 * Attests fulfillment and on-chain settlement of a cross-chain intent.
 */
export function attestBridgeFulfillment(
  intent: CrossChainBridgeIntent,
  params: {
    relayerAddress: `0x${string}`;
    destinationTxHash: `0x${string}`;
    destinationChainId?: number;
    destinationRecipient?: `0x${string}`;
    destinationAmountWei?: bigint;
    timestamp?: number;
  },
  verifyFulfillment?: (intent: CrossChainBridgeIntent, proof: typeof params) => boolean,
): CrossChainBridgeIntent {
  const attestationTimestamp = params.timestamp ?? Date.now();
  if (!Number.isSafeInteger(intent.createdAt) || intent.createdAt < 0) {
    throw new Error('Invalid bridge intent creation timestamp');
  }
  if (attestationTimestamp < intent.createdAt) {
    throw new Error('Bridge attestation timestamp cannot precede intent creation');
  }
  // 先固定经验证的意图和目的链证据，回调修改不能替换最终结算结果。
  intent = { ...intent };
  params = { ...params };
  if (intent.status !== 'pending') {
    throw new Error(`Cannot attest intent in state: ${intent.status}`);
  }
  if (!isValidNonZeroAddress(params.relayerAddress)) {
    throw new Error(`Invalid relayer address: ${params.relayerAddress}`);
  }

  const now = params.timestamp ?? Date.now();
  if (!Number.isSafeInteger(now) || now < 0) {
    throw new Error('Invalid bridge attestation timestamp');
  }
  if (now > intent.expiryTimestamp) {
    return {
      ...intent,
      status: 'expired',
    };
  }
  const destinationTxHashValid = typeof params.destinationTxHash === 'string' &&
    /^0x[0-9a-fA-F]{64}$/.test(params.destinationTxHash) &&
    !ZERO_TX_HASH_PATTERN.test(params.destinationTxHash);
  if (params.destinationChainId !== intent.destinationChainId || params.destinationRecipient?.toLowerCase() !== intent.destinationRecipient.toLowerCase() || typeof params.destinationAmountWei !== 'bigint' || params.destinationAmountWei < intent.minDestinationAmountWei || !destinationTxHashValid) {
    throw new Error('Destination proof does not match bridge intent');
  }
  if (verifyFulfillment?.({ ...intent }, { ...params }) !== true) {
    throw new Error('Verified cross-chain fulfillment proof required');
  }

  return {
    ...intent,
    status: 'settled',
    relayer: params.relayerAddress,
    destinationTxHash: params.destinationTxHash,
  };
}
