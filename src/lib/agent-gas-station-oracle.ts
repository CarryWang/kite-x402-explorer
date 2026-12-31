/**
 * Autonomous AI Agent Gas Station & Network Price Oracle for Kite AI chain.
 * Computes gas fee recommendations, priority fee tiers, and transaction cost
 * estimates across Kite Mainnet and Testnet settlement networks.
 *
 * Supported networks are `kite-mainnet` (base fee 15 Gwei) and `kite-testnet`
 * (base fee 5 Gwei). Base fees can be refreshed at runtime via
 * {@link AgentGasStationOracle.updateBaseFee}.
 */

export type GasSpeedTier = 'SLOW' | 'STANDARD' | 'FAST' | 'INSTANT';

const GAS_SPEED_TIERS: readonly GasSpeedTier[] = ['SLOW', 'STANDARD', 'FAST', 'INSTANT'];

export interface GasPriceRecommendation {
  network: string;
  speed: GasSpeedTier;
  baseFeeGwei: number;
  priorityFeeGwei: number;
  maxFeePerGasGwei: number;
  estimatedWaitSeconds: number;
}

export interface SettlementCostEstimate {
  network: string;
  gasLimit: bigint;
  estimatedCostEth: string;
  estimatedCostUsd: string;
  speed: GasSpeedTier;
  timestamp: number;
}

function ceilFeePercent(baseFeeGwei: number, numerator: bigint, denominator: bigint): number {
  return Number((BigInt(baseFeeGwei) * numerator + denominator - 1n) / denominator);
}

function maxTierFeeGwei(baseFeeGwei: number): bigint {
  return ceilFeeBigInt(baseFeeGwei, 3n, 2n) + 10n;
}

function ceilFeeBigInt(baseFeeGwei: number, numerator: bigint, denominator: bigint): bigint {
  return (BigInt(baseFeeGwei) * numerator + denominator - 1n) / denominator;
}

export class AgentGasStationOracle {
  private networkBaseFeesGwei: Map<string, number> = new Map([
    ['kite-mainnet', 15],
    ['kite-testnet', 5],
  ]);

  /**
   * Validates that `network` is one of the supported settlement networks.
   *
   * @param network - Network identifier to check (e.g. `kite-mainnet`).
   * @throws {RangeError} If the network is not registered in the oracle.
   */
  private requireNetwork(network: string): void {
    if (!this.networkBaseFeesGwei.has(network)) {
      throw new RangeError('Unsupported gas network: ' + String(network));
    }
  }

  /**
   * Returns gas recommendations for all speed tiers on a network.
   *
   * Each tier combines the network base fee with a fixed priority fee and a
   * tier-specific max-fee multiplier, plus an estimated confirmation wait.
   *
   * @param network - Settlement network to price. Defaults to `kite-mainnet`.
   * @returns One {@link GasPriceRecommendation} per tier, ordered
   *   `SLOW`, `STANDARD`, `FAST`, `INSTANT`.
   * @throws {RangeError} If `network` is not a supported settlement network.
   */
  public getRecommendations(network: string = 'kite-mainnet'): GasPriceRecommendation[] {
    this.requireNetwork(network);
    const baseFee = this.networkBaseFeesGwei.get(network)!;

    return [
      {
        network,
        speed: 'SLOW',
        baseFeeGwei: baseFee,
        priorityFeeGwei: 1,
        maxFeePerGasGwei: baseFee + 1,
        estimatedWaitSeconds: 30,
      },
      {
        network,
        speed: 'STANDARD',
        baseFeeGwei: baseFee,
        priorityFeeGwei: 2,
        maxFeePerGasGwei: ceilFeePercent(baseFee, 115n, 100n) + 2,
        estimatedWaitSeconds: 10,
      },
      {
        network,
        speed: 'FAST',
        baseFeeGwei: baseFee,
        priorityFeeGwei: 5,
        maxFeePerGasGwei: ceilFeePercent(baseFee, 130n, 100n) + 5,
        estimatedWaitSeconds: 3,
      },
      {
        network,
        speed: 'INSTANT',
        baseFeeGwei: baseFee,
        priorityFeeGwei: 10,
        maxFeePerGasGwei: ceilFeePercent(baseFee, 150n, 100n) + 10,
        estimatedWaitSeconds: 1,
      },
    ];
  }

  /**
   * Estimates transaction cost in native currency and USD equivalent.
   *
   * The cost is computed from the tier's `maxFeePerGasGwei` multiplied by
   * `gasLimit`, converted from wei to native units (18 decimals), then priced
   * with `nativeTokenPriceUsd`. A zero `gasLimit` or zero price is valid and
   * yields a zero-cost estimate.
   *
   * @param network - Settlement network to price.
   * @param gasLimit - Gas units to reserve. Defaults to `65_000n`, the standard
   *   EIP-3009 `transferWithAuthorization` gas limit.
   * @param speed - Fee tier to price against. Defaults to `STANDARD`.
   * @param nativeTokenPriceUsd - USD price of the network's native token.
   *   Defaults to `2.5`.
   * @returns The estimated cost as fixed-precision native and USD strings.
   * @throws {RangeError} If `network` or `speed` is unsupported, if `gasLimit`
   *   or `nativeTokenPriceUsd` is negative or non-finite, or if the resulting
   *   cost exceeds the supported numeric range.
   */
  public estimateSettlementCost(
    network: string,
    gasLimit: bigint = 65_000n, // standard EIP-3009 transferWithAuthorization gas
    speed: GasSpeedTier = 'STANDARD',
    nativeTokenPriceUsd: number = 2.5 // e.g. Kite / native token USD price
  ): SettlementCostEstimate {
    // 零成本估算仍合法；负数和非有限价格不能产生貌似可用的付款报价。
    if (typeof gasLimit !== 'bigint' || gasLimit < 0n || !Number.isFinite(nativeTokenPriceUsd) || nativeTokenPriceUsd < 0) {
      throw new RangeError('Gas limit and native price must be nonnegative finite inputs');
    }
    if (!GAS_SPEED_TIERS.includes(speed)) {
      throw new RangeError('Unsupported gas speed tier: ' + String(speed));
    }
    const recs = this.getRecommendations(network);
    const tier = recs.find((r) => r.speed === speed)!;

    const maxFeeGwei = BigInt(tier.maxFeePerGasGwei);
    const totalGasWei = gasLimit * maxFeeGwei * 1_000_000_000n;

    // Convert wei to ETH/native unit decimal string
    const etherValue = Number(totalGasWei) / 1e18;
    const costUsd = etherValue * nativeTokenPriceUsd;
    if (!Number.isFinite(etherValue) || !Number.isFinite(costUsd)) {
      throw new RangeError('Settlement cost exceeds the supported numeric range');
    }

    return {
      network,
      gasLimit,
      estimatedCostEth: etherValue.toFixed(8),
      estimatedCostUsd: `$${costUsd.toFixed(6)}`,
      speed,
      timestamp: Date.now(),
    };
  }

  /**
   * Updates base fee for a network based on recent block feedback.
   *
   * The new base fee applies to all subsequent {@link getRecommendations} and
   * {@link estimateSettlementCost} calls for that network.
   *
   * @param network - Settlement network whose base fee is being updated.
   * @param newBaseFeeGwei - New base fee in Gwei; must be a safe integer >= 1.
   * @throws {RangeError} If `network` is not a supported settlement network.
   * @throws {Error} If `newBaseFeeGwei` is not a safe integer or is below 1 Gwei.
   */
  public updateBaseFee(network: string, newBaseFeeGwei: number): void {
    this.requireNetwork(network);
    if (!Number.isSafeInteger(newBaseFeeGwei)) {
      throw new Error('Base fee must be a finite safe integer in Gwei');
    }
    if (newBaseFeeGwei < 1) {
      throw new Error('Base fee cannot be lower than 1 Gwei');
    }
    if (maxTierFeeGwei(newBaseFeeGwei) > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error('Base fee is too high to quote safe maximum fees');
    }
    this.networkBaseFeesGwei.set(network, newBaseFeeGwei);
  }
}
