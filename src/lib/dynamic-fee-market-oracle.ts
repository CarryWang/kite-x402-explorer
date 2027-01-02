import crypto from 'node:crypto';

export type PriorityTier = 'economy' | 'standard' | 'expedited' | 'flash';

export interface FeeQuoteVerificationResult {
  valid: boolean;
  reason?: 'EXPIRED' | 'INVALID_TIMESTAMP' | 'INVALID_PRIORITY_TIER' | 'TAMPERED_DIGEST';
  effectiveFeeUnits?: bigint;
}

export interface MarketConfig {
  /** Target capacity utilization ratio (e.g. 0.8 for 80%) */
  targetUtilizationRatio: number;
  /** Maximum fee adjustment basis points per update step (e.g. 1250 = 12.5%) */
  maxAdjustmentBps: number;
  /** Absolute minimum base fee units permitted in the market (e.g. 1000n = $0.001) */
  minBaseFeeUnits: bigint;
  /** Absolute maximum base fee units cap to protect callers from unbounded surge */
  maxBaseFeeUnits: bigint;
  /** Time-to-live for issued price quotes in seconds */
  quoteTtlSeconds: number;
}

export const DEFAULT_MARKET_CONFIG: MarketConfig = {
  targetUtilizationRatio: 0.8,
  maxAdjustmentBps: 1250, // 12.5% max adjustment per block/step (similar to EIP-1559)
  minBaseFeeUnits: 1000n, // $0.001 at 6-decimal USDC
  maxBaseFeeUnits: 100000n, // $0.100 maximum ceiling
  quoteTtlSeconds: 60,
};

export interface ProviderMarketState {
  providerAddress: `0x${string}`;
  currentBaseFeeUnits: bigint;
  activeRequests: number;
  capacityLimit: number;
  utilizationRatio: number;
  emaUtilization: number;
  totalQuotesIssued: number;
  lastUpdatedTimestamp: number;
}

export interface FeeQuoteRequest {
  providerAddress: `0x${string}`;
  clientAddress: `0x${string}`;
  priorityTier: PriorityTier;
  estimatedTokens?: number;
}

export interface FeeQuote {
  quoteId: string;
  providerAddress: `0x${string}`;
  clientAddress: `0x${string}`;
  priorityTier: PriorityTier;
  baseFeeUnits: bigint;
  priorityTipUnits: bigint;
  totalFeeUnits: bigint;
  issuedAtTimestamp: number;
  expiresAtTimestamp: number;
  quoteDigest: `0x${string}`;
}

export const PRIORITY_TIP_BPS: Record<PriorityTier, number> = {
  economy: 0,
  standard: 50, // 0.5%
  expedited: 200, // 2.0%
  flash: 500, // 5.0%
};

export interface DynamicFeeMarketOracle {
  readonly config: MarketConfig;
  registerProvider(
    providerAddress: `0x${string}`,
    capacityLimit: number,
    initialBaseFeeUnits?: bigint,
    currentTimestamp?: number
  ): ProviderMarketState;
  updateUtilization(
    providerAddress: `0x${string}`,
    activeRequests: number,
    currentTimestamp?: number
  ): ProviderMarketState;
  calculatePriorityTip(baseFeeUnits: bigint, tier: PriorityTier): bigint;
  generateQuote(
    request: FeeQuoteRequest,
    currentTimestamp?: number
  ): FeeQuote;
  verifyQuote(
    quote: FeeQuote,
    currentTimestamp?: number
  ): FeeQuoteVerificationResult;
  getMarketState(providerAddress: `0x${string}`): ProviderMarketState | undefined;
  getAllMarkets(): ProviderMarketState[];
}

export function computeQuoteDigest(
  quote: Omit<FeeQuote, 'quoteDigest'>,
  signingSecret?: string
): `0x${string}` {
  const canonical = [
    quote.quoteId,
    quote.providerAddress.toLowerCase(),
    quote.clientAddress.toLowerCase(),
    quote.priorityTier,
    quote.baseFeeUnits.toString(),
    quote.priorityTipUnits.toString(),
    quote.totalFeeUnits.toString(),
    quote.issuedAtTimestamp.toString(),
    quote.expiresAtTimestamp.toString(),
  ].join(':');

  if (signingSecret && signingSecret.length > 0) {
    const hmac = crypto.createHmac('sha256', signingSecret).update(canonical).digest('hex');
    return `0x${hmac}` as `0x${string}`;
  }
  const hash = crypto.createHash('sha256').update(canonical).digest('hex');
  return `0x${hash}` as `0x${string}`;
}

function isTimestamp(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

// 只接受已知的优先级档位，避免未知字符串被默默当成零小费或命中原型属性。
function priorityTipBps(tier: unknown): number {
  if (typeof tier !== 'string' || !Object.hasOwn(PRIORITY_TIP_BPS, tier)) {
    throw new RangeError(`Unknown priority tier: ${String(tier)}`);
  }
  return PRIORITY_TIP_BPS[tier as PriorityTier];
}

export function createMarketOracle(
  customConfig?: Partial<MarketConfig>,
  signingSecret?: string
): DynamicFeeMarketOracle {
  if (!signingSecret || signingSecret.length === 0) {
    throw new Error('An issuer-held signing secret is required for fee quotes');
  }
  const config: MarketConfig = {
    ...DEFAULT_MARKET_CONFIG,
    ...customConfig,
  };
  // 安装时拒绝无法执行的费率策略，不能等到更新时才在 BigInt 转换中失败。
  if (!Number.isFinite(config.targetUtilizationRatio) || config.targetUtilizationRatio <= 0 ||
      !Number.isSafeInteger(config.maxAdjustmentBps) || config.maxAdjustmentBps < 0 ||
      typeof config.minBaseFeeUnits !== 'bigint' || config.minBaseFeeUnits < 0n ||
      typeof config.maxBaseFeeUnits !== 'bigint' || config.maxBaseFeeUnits < config.minBaseFeeUnits ||
      !Number.isSafeInteger(config.quoteTtlSeconds) || config.quoteTtlSeconds <= 0) {
    throw new Error('Invalid market policy configuration');
  }

  const providers = new Map<string, ProviderMarketState>();
  let quoteCounter = 0;

  function normalizeAddress(addr: string): `0x${string}` {
    const trimmed = typeof addr === 'string' ? addr.trim().toLowerCase() : '';
    if (!/^0x[0-9a-f]{40}$/.test(trimmed) || /^0x0{40}$/.test(trimmed)) {
      throw new Error(`Invalid EVM address format: ${String(addr)}`);
    }
    return trimmed as `0x${string}`;
  }

  function registerProvider(
    providerAddress: `0x${string}`,
    capacityLimit: number,
    initialBaseFeeUnits?: bigint,
    currentTimestamp?: number
  ): ProviderMarketState {
    const normalized = normalizeAddress(providerAddress);
    if (!Number.isSafeInteger(capacityLimit) || capacityLimit <= 0) {
      throw new Error(`capacityLimit must be a positive integer, got ${capacityLimit}`);
    }

    const baseFee = initialBaseFeeUnits ?? config.minBaseFeeUnits;
    if (typeof baseFee !== 'bigint' || baseFee < config.minBaseFeeUnits || baseFee > config.maxBaseFeeUnits) {
      throw new Error(`initialBaseFeeUnits out of bounds [${config.minBaseFeeUnits}, ${config.maxBaseFeeUnits}]`);
    }

    const now = currentTimestamp ?? Math.floor(Date.now() / 1000);
    if (!isTimestamp(now)) throw new Error('Invalid market registration timestamp');
    const state: ProviderMarketState = {
      providerAddress: normalized,
      currentBaseFeeUnits: baseFee,
      activeRequests: 0,
      capacityLimit,
      utilizationRatio: 0,
      emaUtilization: 0,
      totalQuotesIssued: 0,
      lastUpdatedTimestamp: now,
    };

    providers.set(normalized, state);
    return { ...state };
  }

  function updateUtilization(
    providerAddress: `0x${string}`,
    activeRequests: number,
    currentTimestamp?: number
  ): ProviderMarketState {
    const normalized = normalizeAddress(providerAddress);
    const state = providers.get(normalized);
    if (!state) {
      throw new Error(`Provider not registered: ${providerAddress}`);
    }
    if (!Number.isSafeInteger(activeRequests) || activeRequests < 0) {
      throw new Error(`activeRequests must be non-negative integer, got ${activeRequests}`);
    }

    const now = currentTimestamp ?? Math.floor(Date.now() / 1000);
    if (!isTimestamp(now)) throw new Error('Invalid market update timestamp');
    if (now < state.lastUpdatedTimestamp) {
      throw new RangeError('Market update timestamp cannot precede the previous update');
    }
    const rawRatio = activeRequests / state.capacityLimit;
    const utilizationRatio = Math.min(rawRatio, 2.0);

    const alpha = 0.3;
    const emaUtilization = alpha * utilizationRatio + (1 - alpha) * state.emaUtilization;

    let newBaseFee = state.currentBaseFeeUnits;
    const diff = utilizationRatio - config.targetUtilizationRatio;
    if (diff !== 0 && config.maxAdjustmentBps > 0) {
      const deltaBps = Math.min(
        Math.round((Math.abs(diff) / config.targetUtilizationRatio) * config.maxAdjustmentBps),
        config.maxAdjustmentBps
      );
      const adjustment = (state.currentBaseFeeUnits * BigInt(deltaBps)) / 10000n;
      const effectiveAdjustment = adjustment > 0n ? adjustment : 1n;

      if (diff > 0) {
        newBaseFee = state.currentBaseFeeUnits + effectiveAdjustment;
        if (newBaseFee > config.maxBaseFeeUnits) {
          newBaseFee = config.maxBaseFeeUnits;
        }
      } else {
        if (state.currentBaseFeeUnits > effectiveAdjustment + config.minBaseFeeUnits) {
          newBaseFee = state.currentBaseFeeUnits - effectiveAdjustment;
        } else {
          newBaseFee = config.minBaseFeeUnits;
        }
      }
    }

    state.activeRequests = activeRequests;
    state.utilizationRatio = utilizationRatio;
    state.emaUtilization = emaUtilization;
    state.currentBaseFeeUnits = newBaseFee;
    state.lastUpdatedTimestamp = now;

    return { ...state };
  }

  function calculatePriorityTip(baseFeeUnits: bigint, tier: PriorityTier): bigint {
    if (typeof baseFeeUnits !== 'bigint' || baseFeeUnits < 0n) {
      throw new RangeError('Base fee units must be a non-negative bigint');
    }
    const tipBps = priorityTipBps(tier);
    if (tipBps === 0) return 0n;
    return (baseFeeUnits * BigInt(tipBps)) / 10000n;
  }

  function generateQuote(
    request: FeeQuoteRequest,
    currentTimestamp?: number
  ): FeeQuote {
    const normalizedProvider = normalizeAddress(request.providerAddress);
    const normalizedClient = normalizeAddress(request.clientAddress);
    priorityTipBps(request.priorityTier);

    const state = providers.get(normalizedProvider);
    if (!state) {
      throw new Error(`Provider not registered: ${request.providerAddress}`);
    }

    const now = currentTimestamp ?? Math.floor(Date.now() / 1000);
    const expiresAt = now + config.quoteTtlSeconds;
    // 无效时钟及溢出的到期时间须在报价计数和状态发布之前拒绝。
    if (!isTimestamp(now) || !isTimestamp(expiresAt)) throw new Error('Invalid quote timestamp or deadline');
    // 报价不能早于当前市场状态的生效时间，否则会生成倒签的旧费率报价。
    if (now < state.lastUpdatedTimestamp) {
      throw new RangeError('Quote timestamp cannot precede the provider market update');
    }

    quoteCounter += 1;
    state.totalQuotesIssued += 1;

    const baseFeeUnits = state.currentBaseFeeUnits;
    const priorityTipUnits = calculatePriorityTip(baseFeeUnits, request.priorityTier);
    const totalFeeUnits = baseFeeUnits + priorityTipUnits;

    const quoteId = `quote_${now}_${quoteCounter}`;

    const unsignedQuote = {
      quoteId,
      providerAddress: normalizedProvider,
      clientAddress: normalizedClient,
      priorityTier: request.priorityTier,
      baseFeeUnits,
      priorityTipUnits,
      totalFeeUnits,
      issuedAtTimestamp: now,
      expiresAtTimestamp: expiresAt,
    };

    const quoteDigest = computeQuoteDigest(unsignedQuote, signingSecret);

    return {
      ...unsignedQuote,
      quoteDigest,
    };
  }

  function verifyQuote(
    quote: FeeQuote,
    currentTimestamp?: number
  ): FeeQuoteVerificationResult {
    const now = currentTimestamp ?? Math.floor(Date.now() / 1000);

    // Malformed external quotes must be rejected instead of throwing in timestamp or digest formatting.
    if (!quote || typeof quote !== 'object' || Array.isArray(quote)) {
      return { valid: false, reason: 'TAMPERED_DIGEST' };
    }
    if (typeof quote.quoteId !== 'string' || typeof quote.providerAddress !== 'string' ||
        typeof quote.clientAddress !== 'string' || typeof quote.quoteDigest !== 'string' ||
        typeof quote.priorityTier !== 'string' ||
        typeof quote.baseFeeUnits !== 'bigint' || quote.baseFeeUnits < 0n ||
        typeof quote.priorityTipUnits !== 'bigint' || quote.priorityTipUnits < 0n ||
        typeof quote.totalFeeUnits !== 'bigint' || quote.totalFeeUnits < 0n) {
      return { valid: false, reason: 'TAMPERED_DIGEST' };
    }

    if (!isTimestamp(now) || !isTimestamp(quote.issuedAtTimestamp) || !isTimestamp(quote.expiresAtTimestamp)) {
      return { valid: false, reason: 'INVALID_TIMESTAMP' };
    }
    if (now >= quote.expiresAtTimestamp) {
      return { valid: false, reason: 'EXPIRED' };
    }

    if (quote.issuedAtTimestamp > now + 10 || quote.issuedAtTimestamp > quote.expiresAtTimestamp) {
      return { valid: false, reason: 'INVALID_TIMESTAMP' };
    }

    if (typeof quote.priorityTier !== 'string' || !Object.hasOwn(PRIORITY_TIP_BPS, quote.priorityTier)) {
      return { valid: false, reason: 'INVALID_PRIORITY_TIER' };
    }

    const expectedDigest = computeQuoteDigest(quote, signingSecret);
    if (quote.quoteDigest.toLowerCase() !== expectedDigest.toLowerCase()) {
      return { valid: false, reason: 'TAMPERED_DIGEST' };
    }

    // Serialization can turn bigint fee amounts into strings whose digest input is unchanged.
    if (typeof quote.baseFeeUnits !== 'bigint' || quote.baseFeeUnits < 0n ||
        typeof quote.priorityTipUnits !== 'bigint' || quote.priorityTipUnits < 0n ||
        typeof quote.totalFeeUnits !== 'bigint' || quote.totalFeeUnits < 0n) {
      return { valid: false, reason: 'TAMPERED_DIGEST' };
    }
    if (typeof quote.priorityTier !== 'string' || !Object.hasOwn(PRIORITY_TIP_BPS, quote.priorityTier) ||
        quote.priorityTipUnits !== (quote.baseFeeUnits * BigInt(PRIORITY_TIP_BPS[quote.priorityTier])) / 10000n ||
        quote.totalFeeUnits !== quote.baseFeeUnits + quote.priorityTipUnits) {
      return { valid: false, reason: 'TAMPERED_DIGEST' };
    }

    return {
      valid: true,
      effectiveFeeUnits: quote.totalFeeUnits,
    };
  }

  function getMarketState(providerAddress: `0x${string}`): ProviderMarketState | undefined {
    const normalized = normalizeAddress(providerAddress);
    const state = providers.get(normalized);
    return state ? { ...state } : undefined;
  }

  function getAllMarkets(): ProviderMarketState[] {
    return Array.from(providers.values()).map((s) => ({ ...s }));
  }

  return {
    // 公开配置用于检查，不能通过返回对象改写内部报价或费用上限。
    get config() { return { ...config }; },
    registerProvider,
    updateUtilization,
    calculatePriorityTip,
    generateQuote,
    verifyQuote,
    getMarketState,
    getAllMarkets,
  };
}
