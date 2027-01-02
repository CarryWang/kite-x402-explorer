export interface FeeMarketObservation {
  baseFeeGwei: number;
  /** Recent observed priority fees, all from the same network as baseFeeGwei. */
  priorityFeeSamplesGwei: number[];
}

export interface FeeTierRecommendation {
  tier: 'Low' | 'Standard' | 'Fast';
  maxPriorityFeePerGasGwei: number;
  maxFeePerGasGwei: number;
}

/** Illustrative EIP-1559 caps from supplied observations; no inclusion time is predicted. */
export function computeFeeRecommendations(observation: FeeMarketObservation | null): FeeTierRecommendation[] {
  if (
    !observation ||
    typeof observation.baseFeeGwei !== 'number' ||
    !Number.isFinite(observation.baseFeeGwei) ||
    observation.baseFeeGwei < 0 ||
    !Array.isArray(observation.priorityFeeSamplesGwei)
  ) {
    return [];
  }
  const baseCap = 2 * observation.baseFeeGwei;
  if (!Number.isFinite(baseCap)) return [];

  const samples = observation.priorityFeeSamplesGwei
    .filter((fee) => typeof fee === 'number' && Number.isFinite(fee) && fee >= 0)
    .sort((a, b) => a - b);
  if (samples.length === 0) return [];

  // Linear interpolation between the two neighbouring sorted observations, so
  // small sample sets do not collapse every tier onto the same floor sample.
  const percentile = (fraction: number) => {
    const position = (samples.length - 1) * fraction;
    const lower = Math.floor(position);
    const upper = Math.ceil(position);
    if (lower === upper) return samples[lower];
    const value = samples[lower] + (samples[upper] - samples[lower]) * (position - lower);
    return Number.isFinite(value) ? Number(value.toFixed(12)) : samples[lower];
  };

  const recommendations: FeeTierRecommendation[] = [];
  for (const [tier, fraction] of [['Low', 0.25], ['Standard', 0.5], ['Fast', 0.75]] as const) {
    const priority = percentile(fraction);
    const rawMaxFee = baseCap + priority;
    if (!Number.isFinite(rawMaxFee)) return [];
    // A valid EIP-1559 cap must cover at least one base fee plus the tip, so
    // sub-0.0001 Gwei markets cannot round the cap down to zero or below it.
    const minimumMaxFee = observation.baseFeeGwei + priority;
    const rounded = Number(rawMaxFee.toFixed(4));
    recommendations.push({
      tier,
      maxPriorityFeePerGasGwei: priority,
      maxFeePerGasGwei: rounded >= minimumMaxFee ? rounded : rawMaxFee,
    });
  }
  return recommendations;
}
