import { keccak256, toHex, type Hex } from 'viem';

/**
 * Recurring Micropayment Subscriptions & Streaming AI Quota Manager for Kite Chain.
 *
 * Enables autonomous agents to subscribe to recurring data feeds, inference endpoints,
 * and high-frequency tool capabilities using x402-metered micropayment allowances.
 */

export type SubscriptionCadence = 'hourly' | 'daily' | 'weekly' | 'monthly' | 'custom';
export type SubscriptionStatus = 'active' | 'paused' | 'delinquent' | 'cancelled' | 'expired';

export interface SubscriptionPlan {
  planId: string;
  provider: `0x${string}`;
  cadence: SubscriptionCadence;
  periodDurationMs: number;
  baseCostWei: bigint;
  includedUnits: number;
  overageUnitPriceWei: bigint;
  maxSpendCapWei: bigint;
  title: string;
  createdAt: number;
}

export interface SubscriptionRecord {
  subscriptionId: string;
  planId: string;
  subscriber: `0x${string}`;
  provider: `0x${string}`;
  status: SubscriptionStatus;
  currentPeriodStart: number;
  currentPeriodEnd: number;
  periodUnitsConsumed: number;
  periodSpendWei: bigint;
  lifetimeSettledWei: bigint;
  consecutiveFailedRenewals: number;
  maxRetryAttempts: number;
  autoRenew: boolean;
  delegatedAuthSignature?: Hex;
}

export interface UsageRecord {
  usageId: string;
  subscriptionId: string;
  unitsRequested: number;
  chargeWei: bigint;
  timestamp: number;
  metadata?: Record<string, unknown>;
}

export interface RenewalInvoice {
  invoiceId: string;
  subscriptionId: string;
  periodStart: number;
  periodEnd: number;
  totalAmountWei: bigint;
  unitsUsed: number;
  settlementDigest: Hex;
  status: 'paid' | 'failed' | 'disputed';
  generatedAt: number;
  disputedReason?: string;
}

export interface SubscriptionSummary {
  subscriptionId: string;
  planTitle: string;
  status: SubscriptionStatus;
  remainingSpendCapWei: bigint;
  remainingIncludedUnits: number;
  effectiveUsageRate: number;
  nextRenewalTime: number;
  isRenewalDue: boolean;
}

function assertSubscriptionPlan(subscription: SubscriptionRecord, plan: SubscriptionPlan): void {
  // 所有计费/退款查询都绑定原套餐与提供方，不能用另一个套餐替换价格或额度。
  if (subscription.planId !== plan.planId || subscription.provider.toLowerCase() !== plan.provider.toLowerCase()) {
    throw new Error('Subscription plan mismatch');
  }
  // 相同标识的计划仍可能携带无效续费条款；在计费、退款或续费前校验整个计划。
  validateSubscriptionPlan(plan);
}

/**
 * Validates standard 20-byte EVM address format.
 * RegExp.test() coerces its argument, so an array wrapping a valid address (or any
 * other object with a matching toString) must not pass: callers compare the value
 * with toLowerCase() and would throw instead of rejecting the record.
 */
export function isValidAddress(address: unknown): boolean {
  return typeof address === 'string' &&
    /^0x[0-9a-fA-F]{40}$/.test(address) &&
    !/^0x0{40}$/i.test(address);
}

const SUBSCRIPTION_STATUSES: ReadonlySet<string> = new Set([
  'active', 'paused', 'delinquent', 'cancelled', 'expired',
]);

function assertSubscriptionState(subscription: SubscriptionRecord, plan: SubscriptionPlan): void {
  // 持久化或调用方传入的订阅记录可能被篡改；负支出或负用量会绕过费用上限和超额计费。
  if (typeof subscription.subscriptionId !== 'string' || subscription.subscriptionId.trim() === '' ||
      !isValidAddress(subscription.subscriber) || !isValidAddress(subscription.provider) ||
      subscription.subscriber.toLowerCase() === subscription.provider.toLowerCase() ||
      !SUBSCRIPTION_STATUSES.has(subscription.status) ||
      !Number.isSafeInteger(subscription.currentPeriodStart) || subscription.currentPeriodStart < 0 ||
      !Number.isSafeInteger(subscription.currentPeriodEnd) || subscription.currentPeriodEnd < subscription.currentPeriodStart ||
      !Number.isSafeInteger(subscription.periodUnitsConsumed) || subscription.periodUnitsConsumed < 0 ||
      typeof subscription.periodSpendWei !== 'bigint' || subscription.periodSpendWei < 0n ||
      subscription.periodSpendWei > plan.maxSpendCapWei ||
      typeof subscription.lifetimeSettledWei !== 'bigint' || subscription.lifetimeSettledWei < 0n ||
      !Number.isSafeInteger(subscription.consecutiveFailedRenewals) || subscription.consecutiveFailedRenewals < 0 ||
      !Number.isSafeInteger(subscription.maxRetryAttempts) || subscription.maxRetryAttempts <= 0 ||
      typeof subscription.autoRenew !== 'boolean') {
    throw new Error('Invalid subscription state');
  }
}

// 账期统一采用精确毫秒，边界为 [start, end)，到期后不能同时消费和续费。
function billingTime(value: number = Date.now()): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError('Billing timestamp must be a nonnegative safe integer');
  }
  return value;
}

/**
 * Computes standard duration in milliseconds for each cadence type.
 */
export function computePeriodDurationMs(cadence: SubscriptionCadence, customDurationMs?: number): number {
  switch (cadence) {
    case 'hourly':
      return 3600 * 1000;
    case 'daily':
      return 86400 * 1000;
    case 'weekly':
      return 7 * 86400 * 1000;
    case 'monthly':
      return 30 * 86400 * 1000;
    case 'custom':
      if (!customDurationMs || !Number.isSafeInteger(customDurationMs) || customDurationMs <= 0) {
        throw new Error('Custom cadence requires a strictly positive customDurationMs');
      }
      return customDurationMs;
    default:
      throw new Error(`Unsupported subscription cadence: ${cadence}`);
  }
}

/**
 * Validates plan parameters to ensure solvency and invariant guarantees.
 */
export function validateSubscriptionPlan(plan: SubscriptionPlan): void {
  if (typeof plan.planId !== 'string' || plan.planId.trim() === '') {
    throw new Error('Subscription planId must not be empty');
  }
  if (!isValidAddress(plan.provider)) {
    throw new Error(`Invalid provider address: ${plan.provider}`);
  }
  if (!Number.isSafeInteger(plan.periodDurationMs) || plan.periodDurationMs <= 0) {
    throw new Error('Period duration must be strictly positive');
  }
  if (typeof plan.baseCostWei !== 'bigint' || plan.baseCostWei < 0n) {
    throw new Error('Base plan cost cannot be negative');
  }
  if (!Number.isSafeInteger(plan.includedUnits) || plan.includedUnits < 0) {
    throw new Error('Included units must be a non-negative safe integer');
  }
  if (typeof plan.overageUnitPriceWei !== 'bigint' || plan.overageUnitPriceWei < 0n) {
    throw new Error('Overage unit price cannot be negative');
  }
  if (typeof plan.maxSpendCapWei !== 'bigint' || plan.maxSpendCapWei <= 0n) {
    throw new Error('Maximum spend cap must be strictly positive');
  }
  if (plan.baseCostWei > plan.maxSpendCapWei) {
    throw new Error('Base cost cannot exceed maximum period spend cap');
  }
}

/**
 * Initializes a new subscription for a subscriber under the specified plan.
 */
export function createSubscription(
  plan: SubscriptionPlan,
  subscriber: `0x${string}`,
  options?: {
    autoRenew?: boolean;
    maxRetryAttempts?: number;
    delegatedAuthSignature?: Hex;
    startTimestamp?: number;
    verifyInitialPayment?: (plan: SubscriptionPlan, subscriber: `0x${string}`) => boolean;
  }
): SubscriptionRecord {
  // 校验、付款验证和安装使用同一份条款快照，回调不能改写本次订阅的价格或账期。
  const terms = { ...plan };
  const settings = options ? { ...options } : undefined;
  validateSubscriptionPlan(terms);
  if (settings?.autoRenew !== undefined && typeof settings.autoRenew !== 'boolean') {
    throw new Error('autoRenew must be a boolean');
  }

  if (!isValidAddress(subscriber)) {
    throw new Error(`Invalid subscriber address: ${subscriber}`);
  }
  if (subscriber.toLowerCase() === terms.provider.toLowerCase()) {
    throw new Error('Subscriber cannot be identical to provider');
  }
  const now = billingTime(settings?.startTimestamp);
  const periodEnd = billingTime(now + terms.periodDurationMs);
  const maxRetryAttempts = settings?.maxRetryAttempts ?? 3;
  if (!Number.isSafeInteger(maxRetryAttempts) || maxRetryAttempts <= 0) {
    throw new Error('Maximum renewal retry attempts must be a positive safe integer');
  }
  if (terms.baseCostWei > 0n && settings?.verifyInitialPayment?.({ ...terms }, subscriber) !== true) {
    throw new Error('Verified initial payment required before subscription activation');
  }

  return {
    subscriptionId: `sub_${terms.planId}_${subscriber.slice(2, 10)}_${now}`,
    planId: terms.planId,
    subscriber,
    provider: terms.provider,
    status: 'active',
    currentPeriodStart: now,
    currentPeriodEnd: periodEnd,
    periodUnitsConsumed: 0,
    periodSpendWei: terms.baseCostWei,
    lifetimeSettledWei: 0n,
    consecutiveFailedRenewals: 0,
    maxRetryAttempts,
    autoRenew: settings?.autoRenew ?? true,
    delegatedAuthSignature: settings?.delegatedAuthSignature,
  };
}

/**
 * Records usage consumption against an active subscription.
 *
 * Verifies period active status, checks remaining spend cap, applies overage rates
 * once included units are exhausted, and records the spend increment.
 */
export function recordSubscriptionUsage(
  subscription: SubscriptionRecord,
  plan: SubscriptionPlan,
  units: number,
  currentTimestamp?: number
): {
  approved: boolean;
  chargeWei: bigint;
  remainingSpendCapWei: bigint;
  rejectionReason?: string;
} {
  assertSubscriptionPlan(subscription, plan);
  assertSubscriptionState(subscription, plan);
  const now = billingTime(currentTimestamp);

  if (subscription.status !== 'active') {
    return {
      approved: false,
      chargeWei: 0n,
      remainingSpendCapWei: plan.maxSpendCapWei - subscription.periodSpendWei,
      rejectionReason: `Subscription is not active (current status: ${subscription.status})`,
    };
  }

  if (now < subscription.currentPeriodStart || now >= subscription.currentPeriodEnd) {
    return {
      approved: false,
      chargeWei: 0n,
      remainingSpendCapWei: plan.maxSpendCapWei - subscription.periodSpendWei,
      rejectionReason: 'Usage timestamp is outside current subscription billing window',
    };
  }

  if (units <= 0 || !Number.isSafeInteger(units)) {
    return {
      approved: false,
      chargeWei: 0n,
      remainingSpendCapWei: plan.maxSpendCapWei - subscription.periodSpendWei,
      rejectionReason: 'Units requested must be a strictly positive safe integer',
    };
  }

  // Calculate billable overage units
  const previouslyConsumed = subscription.periodUnitsConsumed;
  const newTotalUnits = previouslyConsumed + units;
  if (!Number.isSafeInteger(newTotalUnits)) {
    return {
      approved: false,
      chargeWei: 0n,
      remainingSpendCapWei: plan.maxSpendCapWei - subscription.periodSpendWei,
      rejectionReason: 'Total consumed units exceed the supported safe integer range',
    };
  }

  let billableOverageUnits = 0;
  if (previouslyConsumed >= plan.includedUnits) {
    billableOverageUnits = units;
  } else if (newTotalUnits > plan.includedUnits) {
    billableOverageUnits = newTotalUnits - plan.includedUnits;
  }

  const additionalCostWei = BigInt(billableOverageUnits) * plan.overageUnitPriceWei;
  const projectedSpendWei = subscription.periodSpendWei + additionalCostWei;

  if (projectedSpendWei > plan.maxSpendCapWei) {
    return {
      approved: false,
      chargeWei: 0n,
      remainingSpendCapWei: plan.maxSpendCapWei - subscription.periodSpendWei,
      rejectionReason: `Spend would exceed maximum spend cap of ${plan.maxSpendCapWei} wei (projected: ${projectedSpendWei} wei)`,
    };
  }

  // Apply state update
  subscription.periodUnitsConsumed = newTotalUnits;
  subscription.periodSpendWei = projectedSpendWei;

  return {
    approved: true,
    chargeWei: additionalCostWei,
    remainingSpendCapWei: plan.maxSpendCapWei - projectedSpendWei,
  };
}

/**
 * Transitions an active subscription to paused state.
 */
export function pauseSubscription(subscription: SubscriptionRecord): SubscriptionRecord {
  if (subscription.status !== 'active') {
    throw new Error(`Cannot pause subscription from '${subscription.status}' state`);
  }
  return {
    ...subscription,
    status: 'paused',
  };
}

/**
 * Resumes a paused subscription.
 */
export function resumeSubscription(
  subscription: SubscriptionRecord,
  currentTimestamp?: number
): SubscriptionRecord {
  if (subscription.status !== 'paused') {
    throw new Error(`Cannot resume subscription from '${subscription.status}' state`);
  }
  const now = billingTime(currentTimestamp);
  if (now >= subscription.currentPeriodEnd) {
    return {
      ...subscription,
      status: 'expired',
    };
  }
  return {
    ...subscription,
    status: 'active',
  };
}

/**
 * Cancels a subscription immediately, stopping all auto-renewals and future spends.
 */
export function cancelSubscription(subscription: SubscriptionRecord): SubscriptionRecord {
  if (subscription.status === 'cancelled') {
    throw new Error('Subscription is already cancelled');
  }
  return {
    ...subscription,
    status: 'cancelled',
    autoRenew: false,
  };
}

/**
 * Calculates a fair pro-rated refund if a subscription is cancelled or terminated mid-period.
 */
export function calculateProratedRefund(
  subscription: SubscriptionRecord,
  plan: SubscriptionPlan,
  currentTimestamp?: number
): bigint {
  assertSubscriptionPlan(subscription, plan);
  assertSubscriptionState(subscription, plan);
  if (plan.baseCostWei === 0n) return 0n;

  const now = billingTime(currentTimestamp);
  if (now <= subscription.currentPeriodStart) {
    return plan.baseCostWei;
  }
  if (now >= subscription.currentPeriodEnd) {
    return 0n;
  }

  const elapsedMs = now - subscription.currentPeriodStart;
  const totalPeriodMs = subscription.currentPeriodEnd - subscription.currentPeriodStart;
  const refund = plan.baseCostWei * BigInt(totalPeriodMs - elapsedMs) / BigInt(totalPeriodMs);
  return refund > 0n ? refund : 0n;
}

/**
 * Computes real-time telemetry snapshot and summary for the subscription.
 */
export function getSubscriptionSummary(
  subscription: SubscriptionRecord,
  plan: SubscriptionPlan,
  currentTimestamp?: number
): SubscriptionSummary {
  assertSubscriptionPlan(subscription, plan);
  assertSubscriptionState(subscription, plan);
  const now = billingTime(currentTimestamp);
  const remainingSpendCapWei = plan.maxSpendCapWei > subscription.periodSpendWei
    ? plan.maxSpendCapWei - subscription.periodSpendWei
    : 0n;

  const remainingIncludedUnits = plan.includedUnits > subscription.periodUnitsConsumed
    ? plan.includedUnits - subscription.periodUnitsConsumed
    : 0;

  const effectiveUsageRate = plan.includedUnits > 0
    ? Math.min(1.0, subscription.periodUnitsConsumed / plan.includedUnits)
    : 1.0;

  return {
    subscriptionId: subscription.subscriptionId,
    planTitle: plan.title,
    status: subscription.status,
    remainingSpendCapWei,
    remainingIncludedUnits,
    effectiveUsageRate,
    nextRenewalTime: subscription.currentPeriodEnd,
    isRenewalDue: now >= subscription.currentPeriodEnd && subscription.status === 'active',
  };
}

/**
 * Generates cryptographic settlement digest for the renewal invoice.
 */
export function generateRenewalDigest(
  subscriptionId: string,
  periodStart: number,
  periodEnd: number,
  totalAmountWei: bigint,
  unitsUsed: number,
  secretKey?: string
): Hex {
  const payload = `${subscriptionId}:${periodStart}:${periodEnd}:${totalAmountWei.toString()}:${unitsUsed}:${secretKey ?? 'kite-x402-sub-default'}`;
  return keccak256(toHex(payload));
}

/**
 * Processes automated subscription renewal at the end of a billing period.
 */
export function processSubscriptionRenewal(
  subscription: SubscriptionRecord,
  plan: SubscriptionPlan,
  options: {
    paymentSuccess: boolean;
    currentTimestamp?: number;
    secretKey?: string;
    verifyPayment?: (subscription: SubscriptionRecord, amountWei: bigint) => boolean;
  }
): {
  updatedSubscription: SubscriptionRecord;
  invoice: RenewalInvoice;
} {
  // 续费从已验证的订阅和套餐快照计价，验证回调不能改写账单金额或下一账期。
  if (!options || typeof options.paymentSuccess !== 'boolean') {
    throw new Error('paymentSuccess must be a boolean');
  }
  const currentSubscription = { ...subscription };
  const currentPlan = { ...plan };
  const paymentSuccess = options.paymentSuccess;
  const secretKey = options.secretKey;
  const now = billingTime(options.currentTimestamp);
  if (currentSubscription.status !== 'active' || !currentSubscription.autoRenew) {
    throw new Error('Only active auto-renewing subscriptions can renew');
  }
  if (now < currentSubscription.currentPeriodEnd) {
    throw new Error('Subscription renewal is not due');
  }
  assertSubscriptionPlan(currentSubscription, currentPlan);
  assertSubscriptionState(currentSubscription, currentPlan);
  // 迟到的续费不能把已付费账期锚在早已结束的旧截止时间上，否则付款成功时新账期已过期。
  const nextPeriodStart = paymentSuccess
    ? Math.max(now, currentSubscription.currentPeriodEnd)
    : currentSubscription.currentPeriodStart;
  const nextPeriodEnd = paymentSuccess
    ? billingTime(nextPeriodStart + billingTime(currentPlan.periodDurationMs))
    : currentSubscription.currentPeriodEnd;
  if (paymentSuccess && currentPlan.periodDurationMs === 0) {
    throw new RangeError('Billing period duration must be positive');
  }
  if (paymentSuccess && options.verifyPayment?.({ ...currentSubscription }, currentSubscription.periodSpendWei) !== true) {
    throw new Error('Payment verification required before renewal');
  }
  const invoiceId = `inv_${currentSubscription.subscriptionId}_${currentSubscription.currentPeriodEnd}`;
  const totalAmountWei = currentSubscription.periodSpendWei;
  const unitsUsed = currentSubscription.periodUnitsConsumed;

  const settlementDigest = generateRenewalDigest(
    currentSubscription.subscriptionId,
    currentSubscription.currentPeriodStart,
    currentSubscription.currentPeriodEnd,
    totalAmountWei,
    unitsUsed,
    secretKey
  );

  if (paymentSuccess) {
    const updatedSubscription: SubscriptionRecord = {
      ...currentSubscription,
      status: 'active',
      currentPeriodStart: nextPeriodStart,
      currentPeriodEnd: nextPeriodEnd,
      periodUnitsConsumed: 0,
      periodSpendWei: currentPlan.baseCostWei,
      lifetimeSettledWei: currentSubscription.lifetimeSettledWei + totalAmountWei,
      consecutiveFailedRenewals: 0,
    };

    const invoice: RenewalInvoice = {
      invoiceId,
      subscriptionId: currentSubscription.subscriptionId,
      periodStart: currentSubscription.currentPeriodStart,
      periodEnd: currentSubscription.currentPeriodEnd,
      totalAmountWei,
      unitsUsed,
      settlementDigest,
      status: 'paid',
      generatedAt: now,
    };

    return { updatedSubscription, invoice };
  } else {
    const failedAttempts = currentSubscription.consecutiveFailedRenewals + 1;
    const isNowDelinquent = failedAttempts >= currentSubscription.maxRetryAttempts;

    const updatedSubscription: SubscriptionRecord = {
      ...currentSubscription,
      status: isNowDelinquent ? 'delinquent' : currentSubscription.status,
      consecutiveFailedRenewals: failedAttempts,
    };

    const invoice: RenewalInvoice = {
      invoiceId,
      subscriptionId: currentSubscription.subscriptionId,
      periodStart: currentSubscription.currentPeriodStart,
      periodEnd: currentSubscription.currentPeriodEnd,
      totalAmountWei,
      unitsUsed,
      settlementDigest,
      status: 'failed',
      generatedAt: now,
    };

    return { updatedSubscription, invoice };
  }
}

/**
 * Disputes a renewal invoice within the grace period, pausing the subscription pending review.
 */
export function disputeRenewalInvoice(
  invoice: RenewalInvoice,
  subscription: SubscriptionRecord,
  reason: string
): {
  updatedInvoice: RenewalInvoice;
  updatedSubscription: SubscriptionRecord;
} {
  if (invoice.subscriptionId !== subscription.subscriptionId) {
    throw new Error('Invoice does not belong to this subscription');
  }
  if (subscription.status === 'cancelled' || subscription.status === 'expired') {
    throw new Error(`Cannot dispute invoice for subscription in '${subscription.status}' state`);
  }
  if (!reason || reason.trim() === '') {
    throw new Error('Dispute reason must be provided');
  }
  if (invoice.status === 'disputed') {
    throw new Error('Invoice has already been disputed');
  }

  const updatedInvoice: RenewalInvoice = {
    ...invoice,
    status: 'disputed',
    disputedReason: reason,
  };

  const updatedSubscription: SubscriptionRecord = {
    ...subscription,
    status: 'paused',
  };

  return { updatedInvoice, updatedSubscription };
}
