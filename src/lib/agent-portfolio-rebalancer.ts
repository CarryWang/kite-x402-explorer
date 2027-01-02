/**
 * Autonomous AI Agent Treasury & Portfolio Rebalancer for x402 revenue streams.
 * Enables AI agents to dynamically maintain target liquidity, reserve ratios,
 * and gas reserves across Kite L1 and connected settlement environments.
 */

export interface TokenAllocation {
  tokenSymbol: string;
  tokenAddress: string;
  targetWeightBps: number; // Basis points (e.g., 5000 = 50%)
  minReserveAmount: bigint;
  maxSlippageBps: number;
}

export interface PortfolioAssetBalance {
  tokenSymbol: string;
  tokenAddress: string;
  balance: bigint;
  priceUsdAtomic: bigint; // Scaled by 1e6 (USD micro-units)
  decimals: number;
}

export interface RebalanceInstruction {
  action: 'BUY' | 'SELL' | 'HOLD';
  tokenSymbol: string;
  tokenAddress: string;
  amountAtomic: bigint;
  approxUsdValue: bigint;
  reason: string;
}

export interface RebalanceEvaluationResult {
  agentAddress: string;
  totalPortfolioValueUsd: bigint;
  needsRebalancing: boolean;
  rebalanceThresholdBps: number;
  instructions: RebalanceInstruction[];
  timestamp: number;
}

const FRACTIONAL_BPS_SCALE = 1_000_000_000_000n;

function exceedsDriftThreshold(
  absNumeratorBps: bigint,
  totalPortfolioValueUsd: bigint,
  thresholdBps: number
): boolean {
  if (absNumeratorBps <= 0n || totalPortfolioValueUsd <= 0n) return false;
  if (Number.isInteger(thresholdBps)) {
    return absNumeratorBps >= BigInt(thresholdBps) * totalPortfolioValueUsd;
  }
  const thresholdFloor = Math.floor(thresholdBps);
  const wholeBps = absNumeratorBps / totalPortfolioValueUsd;
  if (wholeBps > BigInt(thresholdFloor)) return true;
  if (wholeBps < BigInt(thresholdFloor)) return false;
  const rem = absNumeratorBps % totalPortfolioValueUsd;
  const scaledFrac = BigInt(Math.round((thresholdBps - thresholdFloor) * Number(FRACTIONAL_BPS_SCALE)));
  return rem * FRACTIONAL_BPS_SCALE >= scaledFrac * totalPortfolioValueUsd;
}

function formatScaledBps(numeratorBps: bigint, denominatorUsd: bigint): number {
  const whole = Number(numeratorBps / denominatorUsd);
  const hundredths = Number(((numeratorBps % denominatorUsd) * 100n) / denominatorUsd);
  return hundredths === 0 ? whole : whole + hundredths / 100;
}

export class AgentPortfolioRebalancer {
  private allocations: Map<string, TokenAllocation> = new Map();
  private rebalanceThresholdBps: number;

  constructor(targetAllocations: TokenAllocation[], rebalanceThresholdBps: number = 200) {
    // 偏离阈值可保留有限小数，资产权重则必须能安全参与 BigInt 计算。
    if (!Number.isFinite(rebalanceThresholdBps) || rebalanceThresholdBps < 0 || rebalanceThresholdBps > 10000) {
      throw new RangeError('Rebalance threshold must be between 0 and 10000 bps');
    }
    let totalWeight = 0;
    for (const alloc of targetAllocations) {
      if (typeof alloc.tokenSymbol !== 'string' || alloc.tokenSymbol.trim().length === 0) {
        throw new Error('Token symbol must be a non-empty string');
      }
      const symbol = alloc.tokenSymbol.trim().toUpperCase();
      if (this.allocations.has(symbol)) {
        throw new Error(`Duplicate target allocation for ${symbol}`);
      }
      if (!Number.isInteger(alloc.targetWeightBps) || alloc.targetWeightBps < 0 || alloc.targetWeightBps > 10000) {
        throw new Error(`Target weight must be an integer between 0 and 10000 for ${alloc.tokenSymbol}`);
      }
      if (typeof alloc.minReserveAmount !== 'bigint' || alloc.minReserveAmount < 0n) {
        throw new Error(`Minimum reserve must be a non-negative bigint for ${alloc.tokenSymbol}`);
      }
      if (!Number.isFinite(alloc.maxSlippageBps) || alloc.maxSlippageBps < 0 || alloc.maxSlippageBps > 10000) {
        throw new Error(`Max slippage must be between 0 and 10000 bps for ${alloc.tokenSymbol}`);
      }
      totalWeight += alloc.targetWeightBps;
      this.allocations.set(symbol, { ...alloc, tokenSymbol: alloc.tokenSymbol.trim() });
    }

    if (totalWeight !== 10000) {
      throw new Error(`Total target allocations must sum exactly to 10000 bps (100%), got ${totalWeight}`);
    }

    validateAllocationAddresses(targetAllocations);
    this.rebalanceThresholdBps = rebalanceThresholdBps;
  }

  /**
   * Evaluates current portfolio balances against target allocation policy.
   */
  public evaluate(
    agentAddress: string,
    balances: PortfolioAssetBalance[]
  ): RebalanceEvaluationResult {
    validateBalanceInputs(balances);
    const supplied = new Set<string>();
    for (const asset of balances) {
      if (typeof asset.tokenSymbol !== 'string' || asset.tokenSymbol.trim().length === 0) {
        throw new Error('Balance token symbol must be a non-empty string');
      }
      const symbol = asset.tokenSymbol.trim().toUpperCase();
      if (supplied.has(symbol)) throw new Error(`Duplicate balance for ${symbol}`);
      supplied.add(symbol);
      const allocation = this.allocations.get(symbol);
      if (allocation && allocation.tokenAddress.toLowerCase() !== asset.tokenAddress.toLowerCase()) {
        throw new Error(`Token address mismatch for ${symbol}`);
      }
      if (asset.balance < 0n || asset.priceUsdAtomic <= 0n || !Number.isInteger(asset.decimals) ||
          asset.decimals < 0 || asset.decimals > 255) {
        throw new Error(`Invalid balance, price, or decimals for ${symbol}`);
      }
    }
    for (const symbol of this.allocations.keys()) {
      if (!supplied.has(symbol)) throw new Error(`Missing balance for ${symbol}`);
    }
    let totalPortfolioValueUsd = 0n;

    const parsedAssets = balances.map((asset) => {
      const divisor = 10n ** BigInt(asset.decimals);
      // Normalized USD value (in 1e6 precision)
      const usdValue = (asset.balance * asset.priceUsdAtomic) / divisor;
      totalPortfolioValueUsd += usdValue;
      return {
        ...asset,
        symbolUpper: asset.tokenSymbol.trim().toUpperCase(),
        usdValue,
      };
    });

    if (totalPortfolioValueUsd === 0n) {
      return {
        agentAddress,
        totalPortfolioValueUsd: 0n,
        needsRebalancing: false,
        rebalanceThresholdBps: this.rebalanceThresholdBps,
        instructions: [],
        timestamp: Date.now(),
      };
    }

    const instructions: RebalanceInstruction[] = [];
    let shouldRebalance = false;

    for (const asset of parsedAssets) {
      const allocation = this.allocations.get(asset.symbolUpper);
      const targetWeightBps = allocation ? allocation.targetWeightBps : 0;
      const minReserveAmount = allocation ? allocation.minReserveAmount : 0n;

      const signedNumeratorBps =
        asset.usdValue * 10000n - BigInt(targetWeightBps) * totalPortfolioValueUsd;
      const absNumeratorBps = signedNumeratorBps < 0n ? -signedNumeratorBps : signedNumeratorBps;
      const currentWeightBps = formatScaledBps(asset.usdValue * 10000n, totalPortfolioValueUsd);
      const weightDeltaBps = formatScaledBps(absNumeratorBps, totalPortfolioValueUsd);

      const targetUsdValue = (totalPortfolioValueUsd * BigInt(targetWeightBps)) / 10000n;
      const deltaUsdValue = asset.usdValue > targetUsdValue
        ? asset.usdValue - targetUsdValue
        : targetUsdValue - asset.usdValue;

      const divisor = 10n ** BigInt(asset.decimals);
      const deltaTokens = asset.priceUsdAtomic > 0n
        ? (deltaUsdValue * divisor) / asset.priceUsdAtomic
        : 0n;

      if (exceedsDriftThreshold(absNumeratorBps, totalPortfolioValueUsd, this.rebalanceThresholdBps)) {
        if (signedNumeratorBps > 0n) {
          const sellable = asset.balance > minReserveAmount
            ? asset.balance - minReserveAmount : 0n;
          const desiredSell = targetWeightBps === 0 ? sellable : deltaTokens;
          const sellAmount = desiredSell < sellable ? desiredSell : sellable;
          if (sellAmount > 0n) {
            shouldRebalance = true;
            instructions.push({
              action: 'SELL',
              tokenSymbol: asset.tokenSymbol,
              tokenAddress: asset.tokenAddress,
              amountAtomic: sellAmount,
              approxUsdValue: (sellAmount * asset.priceUsdAtomic) / divisor,
              reason: `Weight ${currentWeightBps} bps exceeds target ${targetWeightBps} bps by ${weightDeltaBps} bps`,
            });
          } else {
            instructions.push({
              action: 'HOLD',
              tokenSymbol: asset.tokenSymbol,
              tokenAddress: asset.tokenAddress,
              amountAtomic: 0n,
              approxUsdValue: 0n,
              reason: `Weight ${currentWeightBps} bps exceeds target ${targetWeightBps} bps by ${weightDeltaBps} bps, but no balance is available above the minimum reserve`,
            });
          }
        } else if (deltaTokens > 0n) {
          shouldRebalance = true;
          instructions.push({
            action: 'BUY',
            tokenSymbol: asset.tokenSymbol,
            tokenAddress: asset.tokenAddress,
            amountAtomic: deltaTokens,
            approxUsdValue: (deltaTokens * asset.priceUsdAtomic) / divisor,
            reason: `Weight ${currentWeightBps} bps below target ${targetWeightBps} bps by ${weightDeltaBps} bps`,
          });
        } else {
          instructions.push({
            action: 'HOLD',
            tokenSymbol: asset.tokenSymbol,
            tokenAddress: asset.tokenAddress,
            amountAtomic: 0n,
            approxUsdValue: 0n,
            reason: `Weight ${currentWeightBps} bps below target ${targetWeightBps} bps by ${weightDeltaBps} bps, but the deviation is below one atomic unit`,
          });
        }
      } else {
        instructions.push({
          action: 'HOLD',
          tokenSymbol: asset.tokenSymbol,
          tokenAddress: asset.tokenAddress,
          amountAtomic: 0n,
          approxUsdValue: 0n,
          reason: `Weight within deviation threshold (${weightDeltaBps} bps; threshold ${this.rebalanceThresholdBps} bps)`,
        });
      }
    }

    return {
      agentAddress,
      totalPortfolioValueUsd,
      needsRebalancing: shouldRebalance,
      rebalanceThresholdBps: this.rebalanceThresholdBps,
      instructions,
      timestamp: Date.now(),
    };
  }

  public getTargetAllocation(tokenSymbol: string): TokenAllocation | undefined {
    // Allocation keys are normalized with trim() and upper-casing; lookups must
    // use the same normalization so padded user input still finds the target.
    if (typeof tokenSymbol !== 'string') return undefined;
    const allocation = this.allocations.get(tokenSymbol.trim().toUpperCase());
    return allocation ? { ...allocation } : undefined;
  }
}

function validateAllocationAddresses(targetAllocations: TokenAllocation[]): void {
  for (const alloc of targetAllocations) {
    if (typeof alloc.tokenAddress !== 'string' || alloc.tokenAddress.trim().length === 0) {
      throw new Error(`Token address must be a non-empty string for ${alloc.tokenSymbol}`);
    }
  }
}

function validateBalanceInputs(balances: PortfolioAssetBalance[]): void {
  for (const asset of balances) {
    if (typeof asset.tokenSymbol !== 'string' || asset.tokenSymbol.trim().length === 0) {
      throw new Error('Balance token symbol must be a non-empty string');
    }
    const symbol = asset.tokenSymbol.trim().toUpperCase();
    if (typeof asset.tokenAddress !== 'string' || asset.tokenAddress.trim().length === 0) {
      throw new Error(`Balance token address must be a non-empty string for ${symbol}`);
    }
    if (typeof asset.balance !== 'bigint' || typeof asset.priceUsdAtomic !== 'bigint') {
      throw new Error(`Invalid balance, price, or decimals for ${symbol}`);
    }
  }
}
