/**
 * Merchant Volume Fee Tier Engine
 * Calculates dynamic fee rates and tier discounts based on 30-day cumulative settlement volume.
 */

export interface FeeTier {
  id: string;
  name: string;
  minVolumeUsd: number;
  baseFeeBps: number;
  rebatePercent: number;
  maxFeeCapUsd: number;
}

export const DEFAULT_FEE_TIERS: FeeTier[] = [
  { id: 'tier-standard', name: 'Standard', minVolumeUsd: 0, baseFeeBps: 50, rebatePercent: 0, maxFeeCapUsd: 25 },
  { id: 'tier-silver', name: 'Silver', minVolumeUsd: 10_000, baseFeeBps: 40, rebatePercent: 5, maxFeeCapUsd: 20 },
  { id: 'tier-gold', name: 'Gold', minVolumeUsd: 50_000, baseFeeBps: 30, rebatePercent: 10, maxFeeCapUsd: 15 },
  { id: 'tier-platinum', name: 'Platinum', minVolumeUsd: 250_000, baseFeeBps: 20, rebatePercent: 15, maxFeeCapUsd: 10 },
  { id: 'tier-diamond', name: 'Diamond', minVolumeUsd: 1_000_000, baseFeeBps: 10, rebatePercent: 20, maxFeeCapUsd: 5 },
];

export interface FeeCalculationResult {
  tier: FeeTier;
  grossAmountUsd: number;
  feeAmountUsd: number;
  rebateAmountUsd: number;
  netSettlementUsd: number;
  effectiveRateBps: number;
  nextTier: FeeTier | null;
  volumeToNextTierUsd: number;
}

export class MerchantFeeTierEngine {
  private tiers: FeeTier[];

  constructor(customTiers?: FeeTier[]) {
    if (customTiers !== undefined && !Array.isArray(customTiers)) {
      throw new Error('Invalid fee tier configuration');
    }
    const tiers = customTiers || DEFAULT_FEE_TIERS;
    const ids = new Set<string>();
    const thresholds = new Set<number>();
    for (const tier of tiers) {
      if (!tier || typeof tier !== 'object' || Array.isArray(tier) ||
          typeof tier.id !== 'string' || tier.id.trim().length === 0 ||
          typeof tier.name !== 'string' || tier.name.trim().length === 0 ||
          !Number.isFinite(tier.minVolumeUsd)) {
        throw new Error('Invalid fee tier configuration');
      }
      if (ids.has(tier.id)) throw new Error('Invalid fee tier configuration: duplicate tier id');
      if (thresholds.has(tier.minVolumeUsd)) throw new Error('Invalid fee tier configuration: duplicate volume threshold');
      ids.add(tier.id);
      thresholds.add(tier.minVolumeUsd);
    }
    // 安装和校验私有费率快照，调用方后续修改对象不能改变生效策略。
    this.tiers = tiers.map((tier) => ({ ...tier })).sort((a, b) => a.minVolumeUsd - b.minVolumeUsd);
    if (this.tiers.length === 0 || this.tiers[0].minVolumeUsd !== 0 || this.tiers.some((tier) =>
      !Number.isFinite(tier.minVolumeUsd) || tier.minVolumeUsd < 0 ||
      !Number.isFinite(tier.baseFeeBps) || tier.baseFeeBps < 0 || tier.baseFeeBps > 10000 ||
      !Number.isFinite(tier.rebatePercent) || tier.rebatePercent < 0 || tier.rebatePercent > 100 ||
      !Number.isFinite(tier.maxFeeCapUsd) || tier.maxFeeCapUsd < 0
    )) {
      throw new Error('Invalid fee tier configuration');
    }
  }

  private validateVolume(volumeUsd: number): void {
    if (!Number.isFinite(volumeUsd)) {
      throw new Error('Volume must be finite');
    }
    if (volumeUsd < 0) {
      throw new Error('Volume must be non-negative');
    }
  }

  public getTierForVolume(volumeUsd: number): FeeTier {
    this.validateVolume(volumeUsd);
    let currentTier = this.tiers[0];
    for (const tier of this.tiers) {
      if (volumeUsd >= tier.minVolumeUsd) {
        currentTier = tier;
      } else {
        break;
      }
    }
    return { ...currentTier };
  }

  public getNextTier(volumeUsd: number): FeeTier | null {
    this.validateVolume(volumeUsd);
    for (const tier of this.tiers) {
      if (tier.minVolumeUsd > volumeUsd) {
        return { ...tier };
      }
    }
    return null;
  }

  public calculateFee(volumeUsd: number, transactionAmountUsd: number): FeeCalculationResult {
    if (!Number.isFinite(volumeUsd) || !Number.isFinite(transactionAmountUsd)) {
      throw new Error('Volume and transaction amount must be finite');
    }
    if (volumeUsd < 0 || transactionAmountUsd < 0) {
      throw new Error('Volume and transaction amount must be non-negative');
    }
    const tier = this.getTierForVolume(volumeUsd);
    const nextTier = this.getNextTier(volumeUsd);
    const volumeToNextTierUsd = nextTier ? Math.max(0, nextTier.minVolumeUsd - volumeUsd) : 0;

    // Multiply by a unit fraction so large finite amounts do not overflow before bps/percent scaling.
    const rawFee = transactionAmountUsd * (tier.baseFeeBps / 10000);
    const feeAmountUsd = Math.min(rawFee, tier.maxFeeCapUsd, transactionAmountUsd);
    const rebateAmountUsd = feeAmountUsd * (tier.rebatePercent / 100);
    const effectiveFee = feeAmountUsd - rebateAmountUsd;
    const netSettlementUsd = transactionAmountUsd - effectiveFee;
    const effectiveRateBps = transactionAmountUsd > 0 ? (effectiveFee / transactionAmountUsd) * 10000 : 0;

    return {
      tier,
      grossAmountUsd: transactionAmountUsd,
      feeAmountUsd,
      rebateAmountUsd,
      netSettlementUsd,
      effectiveRateBps,
      nextTier,
      volumeToNextTierUsd,
    };
  }
}
