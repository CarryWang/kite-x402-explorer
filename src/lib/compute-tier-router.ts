/**
 * Compute Tier Router & Intelligent AI Model Execution Allocator for Kite Chain.
 *
 * Coordinates multi-model LLM/compute routing across micro-tiers (Nano, Balanced, Reasoning, Deep-Inference)
 * under x402 payment constraints. Ensures deterministic execution ticket generation,
 * dynamic budget fallback, and strict SLA latency adherence.
 */
import { keccak256, toHex } from 'viem';

export type ComputeTier = 'nano' | 'balanced' | 'reasoning' | 'deep-inference';

export interface TierSpecification {
  tier: ComputeTier;
  displayName: string;
  baseCostUnits: bigint;
  tokenRatePer1kUnits: bigint;
  maxContextTokens: number;
  maxOutputTokens: number;
  p95LatencyMs: number;
  supportsReasoning: boolean;
  modelIdentifier: string;
}

export interface ComputeRoutingRequest {
  requestId: string;
  payer: `0x${string}`;
  promptTokens: number;
  maxCompletionTokens: number;
  maxBudgetUnits: bigint;
  maxAllowedLatencyMs?: number;
  requireReasoning?: boolean;
  preferredTier?: ComputeTier;
  network?: 'eip155:2366' | 'eip155:2368';
}

export interface RoutingDecision {
  requestId: string;
  isRoutable: boolean;
  selectedTier?: ComputeTier;
  modelIdentifier?: string;
  estimatedCostUnits: bigint;
  baseCostUnits: bigint;
  tokenCostUnits: bigint;
  estimatedLatencyMs: number;
  fallbackTriggered: boolean;
  executionTicketHash?: string;
  rejectionReason?: string;
}

/**
 * Standard tier specs calibrated for Kite AI agent micro-transactions (18-decimal base).
 */
export const DEFAULT_TIER_SPECIFICATIONS: Record<ComputeTier, TierSpecification> = {
  nano: {
    tier: 'nano',
    displayName: 'Kite Nano Micro-Inference',
    baseCostUnits: 100_000_000_000_000n, // 0.0001
    tokenRatePer1kUnits: 50_000_000_000_000n, // 0.00005 per 1k tokens
    maxContextTokens: 8192,
    maxOutputTokens: 2048,
    p95LatencyMs: 120,
    supportsReasoning: false,
    modelIdentifier: 'kite-nano-v1',
  },
  balanced: {
    tier: 'balanced',
    displayName: 'Kite Balanced Agent Model',
    baseCostUnits: 500_000_000_000_000n, // 0.0005
    tokenRatePer1kUnits: 200_000_000_000_000n, // 0.0002 per 1k tokens
    maxContextTokens: 32768,
    maxOutputTokens: 8192,
    p95LatencyMs: 450,
    supportsReasoning: false,
    modelIdentifier: 'kite-balanced-v2',
  },
  reasoning: {
    tier: 'reasoning',
    displayName: 'Kite Reasoning CoT Engine',
    baseCostUnits: 2_000_000_000_000_000n, // 0.002
    tokenRatePer1kUnits: 1_000_000_000_000_000n, // 0.001 per 1k tokens
    maxContextTokens: 65536,
    maxOutputTokens: 16384,
    p95LatencyMs: 1800,
    supportsReasoning: true,
    modelIdentifier: 'kite-reasoning-r1',
  },
  'deep-inference': {
    tier: 'deep-inference',
    displayName: 'Kite Deep-Inference Pro',
    baseCostUnits: 8_000_000_000_000_000n, // 0.008
    tokenRatePer1kUnits: 4_000_000_000_000_000n, // 0.004 per 1k tokens
    maxContextTokens: 131072,
    maxOutputTokens: 32768,
    p95LatencyMs: 4200,
    supportsReasoning: true,
    modelIdentifier: 'kite-deep-math-r1',
  },
};

/**
 * Calculates total expected execution cost for a given tier and token load.
 */
export function estimateTierCost(
  spec: TierSpecification,
  promptTokens: number,
  maxCompletionTokens: number
): { totalCostUnits: bigint; baseCostUnits: bigint; tokenCostUnits: bigint } {
  if (!Number.isSafeInteger(promptTokens) || !Number.isSafeInteger(maxCompletionTokens) ||
      promptTokens < 0 || maxCompletionTokens < 0 || spec.baseCostUnits < 0n || spec.tokenRatePer1kUnits < 0n) {
    throw new Error('Token counts and tier prices must be nonnegative integers');
  }
  const totalTokens = BigInt(promptTokens) + BigInt(maxCompletionTokens);
  const tokenCostUnits = (totalTokens * spec.tokenRatePer1kUnits + 999n) / 1000n;
  const totalCostUnits = spec.baseCostUnits + tokenCostUnits;
  return {
    totalCostUnits,
    baseCostUnits: spec.baseCostUnits,
    tokenCostUnits,
  };
}

/**
 * Generates a deterministic hex hash for execution ticket verification.
 */
export function computeExecutionTicketHash(
  requestId: string,
  payer: string,
  tier: string,
  model: string,
  costUnits: bigint
): string {
  // A content commitment, not an authorization or proof of payment.
  return keccak256(toHex(JSON.stringify([requestId, payer.toLowerCase(), tier, model, costUnits.toString()])));
}

const EVM_ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const ZERO_ADDRESS_PATTERN = /^0x0{40}$/i;

function isValidPayer(payer: unknown): payer is `0x${string}` {
  return typeof payer === 'string' && EVM_ADDRESS_PATTERN.test(payer) && !ZERO_ADDRESS_PATTERN.test(payer);
}

/**
 * Selects the optimal model compute tier matching budget, latency, token limits,
 * and reasoning requirements. Performs graceful degradation when preferred tiers
 * exceed budget.
 */
export function routeComputeRequest(
  request: ComputeRoutingRequest,
  tierSpecs: Record<ComputeTier, TierSpecification> = DEFAULT_TIER_SPECIFICATIONS
): RoutingDecision {
  // JSON-deserialized requests can carry a string or number budget instead of bigint.
  if (typeof request.maxBudgetUnits !== 'bigint' || request.maxBudgetUnits <= 0n) {
    return {
      requestId: request.requestId,
      isRoutable: false,
      estimatedCostUnits: 0n,
      baseCostUnits: 0n,
      tokenCostUnits: 0n,
      estimatedLatencyMs: 0,
      fallbackTriggered: false,
      rejectionReason: 'Maximum budget must be a positive bigint',
    };
  }

  // Ticket hashing lowercases the payer, so malformed values must be rejected before routing.
  if (!isValidPayer(request.payer)) {
    return {
      requestId: request.requestId,
      isRoutable: false,
      estimatedCostUnits: 0n,
      baseCostUnits: 0n,
      tokenCostUnits: 0n,
      estimatedLatencyMs: 0,
      fallbackTriggered: false,
      rejectionReason: 'Payer must be a valid non-zero EVM address',
    };
  }

  if (!Number.isSafeInteger(request.promptTokens) || !Number.isSafeInteger(request.maxCompletionTokens) ||
      request.promptTokens <= 0 || request.maxCompletionTokens < 0) {
    return {
      requestId: request.requestId,
      isRoutable: false,
      estimatedCostUnits: 0n,
      baseCostUnits: 0n,
      tokenCostUnits: 0n,
      estimatedLatencyMs: 0,
      fallbackTriggered: false,
      rejectionReason: 'Prompt tokens must be > 0 and completion tokens >= 0',
    };
  }

  if (request.network !== undefined && request.network !== 'eip155:2368') {
    return {
      requestId: request.requestId,
      isRoutable: false,
      estimatedCostUnits: 0n,
      baseCostUnits: 0n,
      tokenCostUnits: 0n,
      estimatedLatencyMs: 0,
      fallbackTriggered: false,
      rejectionReason: request.network === 'eip155:2366'
        ? 'Mainnet USDC.e pricing requires a separate six-decimal tier table'
        : `Unsupported compute pricing network: ${String(request.network)}`,
    };
  }

  if (request.maxAllowedLatencyMs !== undefined &&
      (!Number.isSafeInteger(request.maxAllowedLatencyMs) || request.maxAllowedLatencyMs <= 0)) {
    return {
      requestId: request.requestId,
      isRoutable: false,
      estimatedCostUnits: 0n,
      baseCostUnits: 0n,
      tokenCostUnits: 0n,
      estimatedLatencyMs: 0,
      fallbackTriggered: false,
      rejectionReason: 'SLA latency limit must be a positive integer',
    };
  }

  const candidateTiers: ComputeTier[] = ['deep-inference', 'reasoning', 'balanced', 'nano'];

  // Filter candidates that support reasoning if requested
  const reasoningFiltered = request.requireReasoning
    ? candidateTiers.filter((t) => tierSpecs[t].supportsReasoning)
    : candidateTiers;

  if (reasoningFiltered.length === 0) {
    return {
      requestId: request.requestId,
      isRoutable: false,
      estimatedCostUnits: 0n,
      baseCostUnits: 0n,
      tokenCostUnits: 0n,
      estimatedLatencyMs: 0,
      fallbackTriggered: false,
      rejectionReason: 'No compute tiers support required reasoning capabilities',
    };
  }

  if (request.preferredTier !== undefined &&
      (typeof request.preferredTier !== 'string' || !Object.hasOwn(tierSpecs, request.preferredTier))) {
    return {
      requestId: request.requestId,
      isRoutable: false,
      estimatedCostUnits: 0n,
      baseCostUnits: 0n,
      tokenCostUnits: 0n,
      estimatedLatencyMs: 0,
      fallbackTriggered: false,
      rejectionReason: `Unsupported preferred compute tier: ${String(request.preferredTier)}`,
    };
  }

  // Determine starting preferred tier
  let targetTierOrder: ComputeTier[];
  if (request.preferredTier && tierSpecs[request.preferredTier]) {
    const prefIndex = reasoningFiltered.indexOf(request.preferredTier);
    if (prefIndex >= 0) {
      targetTierOrder = [
        request.preferredTier,
        ...reasoningFiltered.filter((t) => t !== request.preferredTier),
      ];
    } else {
      targetTierOrder = reasoningFiltered;
    }
  } else {
    targetTierOrder = reasoningFiltered;
  }

  let fallbackTriggered = false;

  for (const tierName of targetTierOrder) {
    const spec = tierSpecs[tierName];
    if (!spec) continue;

    // 模型上下文包含输入和预留输出，不能只按 prompt 判断容量。
    if (request.promptTokens + request.maxCompletionTokens > spec.maxContextTokens) {
      continue;
    }
    if (request.maxCompletionTokens > spec.maxOutputTokens) {
      continue;
    }

    // Check latency constraint if specified
    if (request.maxAllowedLatencyMs !== undefined && spec.p95LatencyMs > request.maxAllowedLatencyMs) {
      continue;
    }

    // Check pricing
    const cost = estimateTierCost(spec, request.promptTokens, request.maxCompletionTokens);
    if (cost.totalCostUnits <= request.maxBudgetUnits) {
      if (request.preferredTier && tierName !== request.preferredTier) {
        fallbackTriggered = true;
      }
      const ticketHash = computeExecutionTicketHash(
        request.requestId,
        request.payer,
        spec.tier,
        spec.modelIdentifier,
        cost.totalCostUnits
      );

      return {
        requestId: request.requestId,
        isRoutable: true,
        selectedTier: spec.tier,
        modelIdentifier: spec.modelIdentifier,
        estimatedCostUnits: cost.totalCostUnits,
        baseCostUnits: cost.baseCostUnits,
        tokenCostUnits: cost.tokenCostUnits,
        estimatedLatencyMs: spec.p95LatencyMs,
        fallbackTriggered,
        executionTicketHash: ticketHash,
      };
    }
  }

  return {
    requestId: request.requestId,
    isRoutable: false,
    estimatedCostUnits: 0n,
    baseCostUnits: 0n,
    tokenCostUnits: 0n,
    estimatedLatencyMs: 0,
    fallbackTriggered: false,
    rejectionReason: 'Insufficient budget or incompatible constraints across all compute tiers',
  };
}
