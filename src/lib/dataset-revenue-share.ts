/**
 * AI Dataset Annotation Quality Verifier & Batch Revenue Share Allocator for Kite Chain.
 *
 * Distributes x402 revenue to crowdsourced AI data contributors and annotation agents
 * proportionally weighted by token volume and cryptographic quality audit scores.
 */

export interface DataContributor {
  contributorAddress: `0x${string}`;
  acceptedTokensCount: number;
  qualityScoreBps: number; // 0 to 10000 bps (10000 = 100% quality)
  batchDeliverableHash?: `0x${string}`;
}

export interface ContributorPayout {
  contributorAddress: `0x${string}`;
  weightScore: bigint;
  allocatedWei: bigint;
  effectivePercentageBps: number;
}

export interface DatasetBatchSummary {
  totalTokens: number;
  averageQualityBps: number;
  totalContributors: number;
  totalPayoutWei: bigint;
  dustRefundWei: bigint;
  payouts: ContributorPayout[];
}

const EVM_ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const ZERO_ADDRESS_PATTERN = /^0x0{40}$/i;

function isValidContributorAddress(address: unknown): address is string {
  return typeof address === 'string' &&
    EVM_ADDRESS_PATTERN.test(address) &&
    !ZERO_ADDRESS_PATTERN.test(address);
}

/**
 * Calculates quality-weighted revenue share allocations for dataset contributors.
 * Weight = tokensCount * qualityScoreBps.
 * Invariant: sum(payouts.allocatedWei) + dustRefundWei === totalPoolWei.
 */
export function calculateWeightedRevenueShare(
  totalPoolWei: bigint,
  contributors: DataContributor[]
): DatasetBatchSummary {
  // 负资金池会产生负的退款/分配额；贡献者地址无效时付款无法安全执行。
  if (typeof totalPoolWei !== 'bigint' || totalPoolWei < 0n) {
    throw new RangeError('Total revenue pool must be a non-negative bigint');
  }
  if (!Array.isArray(contributors) || contributors.some((c) => !isValidContributorAddress(c.contributorAddress))) {
    throw new Error('Each contributor must specify a valid nonzero EVM address');
  }
  if (contributors.some((c) => !Number.isSafeInteger(c.acceptedTokensCount) || c.acceptedTokensCount < 0 || !Number.isInteger(c.qualityScoreBps) || c.qualityScoreBps < 0 || c.qualityScoreBps > 10000)) {
    throw new Error('Contributor token count or quality score is invalid');
  }
  if (contributors.length === 0 || totalPoolWei <= 0n) {
    return {
      totalTokens: 0,
      averageQualityBps: 0,
      totalContributors: 0,
      totalPayoutWei: 0n,
      dustRefundWei: totalPoolWei,
      payouts: [],
    };
  }

  // Filter contributors meeting minimum quality threshold (e.g. 5000 bps = 50%)
  const qualified = contributors.filter((c) => c.qualityScoreBps >= 5000 && c.acceptedTokensCount > 0);
  if (qualified.length === 0) {
    return {
      totalTokens: 0,
      averageQualityBps: 0,
      totalContributors: 0,
      totalPayoutWei: 0n,
      dustRefundWei: totalPoolWei,
      payouts: [],
    };
  }

  const weights = qualified.map((c) => BigInt(c.acceptedTokensCount) * BigInt(c.qualityScoreBps));
  const totalWeight = weights.reduce((acc, curr) => acc + curr, 0n);

  let distributedWei = 0n;
  const payouts: ContributorPayout[] = qualified.map((c, idx) => {
    const isLast = idx === qualified.length - 1;
    const share = isLast
      ? totalPoolWei - distributedWei
      : (totalPoolWei * weights[idx]) / totalWeight;

    distributedWei += share;
    const effectiveBps = Number((weights[idx] * 10000n) / totalWeight);

    return {
      contributorAddress: c.contributorAddress,
      weightScore: weights[idx],
      allocatedWei: share,
      effectivePercentageBps: effectiveBps,
    };
  });

  const totalTokens = qualified.reduce((acc, curr) => acc + curr.acceptedTokensCount, 0);
  const totalQuality = qualified.reduce((acc, curr) => acc + curr.qualityScoreBps, 0);
  const averageQualityBps = Math.round(totalQuality / qualified.length);

  return {
    totalTokens,
    averageQualityBps,
    totalContributors: qualified.length,
    totalPayoutWei: totalPoolWei,
    dustRefundWei: 0n,
    payouts,
  };
}

/**
 * Validates whether an annotation batch satisfies quality standards before escrow release.
 */
export function evaluateBatchThresholds(
  batch: DatasetBatchSummary,
  minAcceptableQualityBps: number = 7000 // 70%
): { isAcceptable: boolean; reason?: string } {
  // 质量门槛使用整数基点；NaN 比较不能被当作验收通过。
  if (!Number.isInteger(minAcceptableQualityBps) || minAcceptableQualityBps < 0 || minAcceptableQualityBps > 10000) {
    throw new RangeError('Quality threshold must be an integer between 0 and 10000 bps');
  }
  // 批次摘要字段自身无效时也必须拒绝，避免 NaN 比较落入放行分支。
  if (!Number.isSafeInteger(batch.totalContributors) || batch.totalContributors < 0) {
    throw new RangeError('Batch totalContributors must be a non-negative integer');
  }
  if (!Number.isInteger(batch.averageQualityBps) || batch.averageQualityBps < 0 || batch.averageQualityBps > 10000) {
    throw new RangeError('Batch average quality must be an integer between 0 and 10000 bps');
  }
  if (batch.totalContributors === 0) {
    return { isAcceptable: false, reason: 'No contributors met minimum qualification criteria' };
  }
  if (batch.averageQualityBps < minAcceptableQualityBps) {
    return {
      isAcceptable: false,
      reason: `Average batch quality ${batch.averageQualityBps} bps is below required threshold ${minAcceptableQualityBps} bps`,
    };
  }
  return { isAcceptable: true };
}
