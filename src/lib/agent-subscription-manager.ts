/**
 * Autonomous AI Agent Recurring Subscription & Allowance Manager for x402 services.
 * Allows agents to establish periodic billing agreements, track allowance budgets,
 * and renew service capabilities without manual human intervention.
 */

export type SubscriptionInterval = 'DAILY' | 'WEEKLY' | 'MONTHLY';
export type SubscriptionStatus = 'ACTIVE' | 'PAUSED' | 'CANCELLED' | 'EXPIRED';

export interface SubscriptionPlan {
  planId: string;
  name: string;
  priceAtomic: bigint;
  interval: SubscriptionInterval;
  intervalMs: number;
  maxCallsPerInterval: number;
}

export interface AgentSubscription {
  subscriptionId: string;
  subscriberAgent: string;
  providerAgent: string;
  planId: string;
  priceAtomic: bigint;
  status: SubscriptionStatus;
  startedAt: number;
  currentPeriodStart: number;
  currentPeriodEnd: number;
  callsConsumedThisPeriod: number;
  totalSettledAmountAtomic: bigint;
  lastRenewalTxHash?: string;
}

const INTERVAL_MS: Record<SubscriptionInterval, number> = {
  DAILY: 24 * 60 * 60 * 1000,
  WEEKLY: 7 * 24 * 60 * 60 * 1000,
  MONTHLY: 30 * 24 * 60 * 60 * 1000,
};

export class AgentSubscriptionManager {
  private plans: Map<string, SubscriptionPlan> = new Map();
  private subscriptions: Map<string, AgentSubscription> = new Map();
  private usedPaymentTxHashes: Set<string> = new Set();
  private pendingPaymentTxHashes: Set<string> = new Set();
  private renewingSubscriptions: Set<string> = new Set();

  constructor(private readonly verifyPayment?: (
    txHash: string,
    payment: Readonly<{ subscriberAgent: string; providerAgent: string; planId: string; amountAtomic: bigint }>
  ) => boolean) {}

  /**
   * Registers a subscription plan.
   */
  public registerPlan(
    planId: string,
    name: string,
    priceAtomic: bigint,
    interval: SubscriptionInterval,
    maxCallsPerInterval: number = 1000
  ): SubscriptionPlan {
    if (typeof planId !== 'string' || planId.trim().length === 0) {
      throw new Error('Subscription planId must be a non-empty string');
    }
    if (typeof name !== 'string' || name.trim().length === 0) {
      throw new Error('Subscription plan name must be a non-empty string');
    }
    // 周期必须是表内的字符串自有键；原型属性或对象转换不能生成有效到期时间。
    if (typeof priceAtomic !== 'bigint' || priceAtomic <= 0n || !Number.isSafeInteger(maxCallsPerInterval) || maxCallsPerInterval <= 0 || typeof interval !== 'string' || !Object.hasOwn(INTERVAL_MS, interval)) {
      throw new Error('Invalid subscription plan');
    }
    const plan: SubscriptionPlan = {
      planId,
      name,
      priceAtomic,
      interval,
      intervalMs: INTERVAL_MS[interval],
      maxCallsPerInterval,
    };
    this.plans.set(planId, plan);
    return { ...plan };
  }

  /**
   * Subscribes an agent to a plan.
   */
  public subscribe(
    subscriberAgent: string,
    providerAgent: string,
    planId: string,
    initialPaymentTxHash: string
  ): AgentSubscription {
    if (typeof subscriberAgent !== 'string' || subscriberAgent.trim().length === 0 ||
        typeof providerAgent !== 'string' || providerAgent.trim().length === 0) {
      throw new Error('Subscriber and provider agents must be non-empty strings');
    }
    if (typeof initialPaymentTxHash !== 'string' || initialPaymentTxHash.trim().length === 0) {
      throw new Error('Payment transaction already used or missing');
    }
    // 同一笔交易哈希的大小写和首尾空白不应被当作不同的付款再次使用。
    initialPaymentTxHash = initialPaymentTxHash.trim();
    const subscriber = subscriberAgent.trim().toLowerCase();
    const provider = providerAgent.trim().toLowerCase();
    const plan = this.plans.get(planId);
    if (!plan) {
      throw new Error(`Plan ${planId} not found`);
    }
    const txKey = this.reserveVerifiedPayment(initialPaymentTxHash, {
      subscriberAgent: subscriber, providerAgent: provider,
      planId, amountAtomic: plan.priceAtomic,
    });
    try {
      const now = Date.now();
      const subscriptionId = `sub_${now}_${Math.random().toString(36).substring(2, 8)}`;

      const sub: AgentSubscription = {
        subscriptionId,
        subscriberAgent: subscriber,
        providerAgent: provider,
        planId,
        priceAtomic: plan.priceAtomic,
        status: 'ACTIVE',
        startedAt: now,
        currentPeriodStart: now,
        currentPeriodEnd: now + plan.intervalMs,
        callsConsumedThisPeriod: 0,
        totalSettledAmountAtomic: plan.priceAtomic,
        lastRenewalTxHash: initialPaymentTxHash,
      };

      this.subscriptions.set(subscriptionId, sub);
      this.usedPaymentTxHashes.add(txKey);
      return { ...sub };
    } finally {
      this.pendingPaymentTxHashes.delete(txKey);
    }
  }

  /**
   * Checks if an agent has active access and records usage.
   */
  public recordCall(subscriptionId: string): { allowed: boolean; remainingCalls: number; reason?: string } {
    const sub = this.subscriptions.get(subscriptionId);
    if (!sub) {
      return { allowed: false, remainingCalls: 0, reason: 'Subscription not found' };
    }

    const now = Date.now();
    if (sub.status !== 'ACTIVE') {
      return { allowed: false, remainingCalls: 0, reason: `Subscription is ${sub.status}` };
    }

    if (now >= sub.currentPeriodEnd) {
      sub.status = 'EXPIRED';
      return { allowed: false, remainingCalls: 0, reason: 'Subscription period expired; renewal required' };
    }

    const plan = this.plans.get(sub.planId)!;
    if (sub.callsConsumedThisPeriod >= plan.maxCallsPerInterval) {
      return { allowed: false, remainingCalls: 0, reason: 'Usage allowance quota exceeded for current period' };
    }

    sub.callsConsumedThisPeriod += 1;
    return {
      allowed: true,
      remainingCalls: plan.maxCallsPerInterval - sub.callsConsumedThisPeriod,
    };
  }

  /**
   * Renews subscription for next period with settlement tx hash.
   */
  public renew(subscriptionId: string, renewalTxHash: string): AgentSubscription {
    if (typeof renewalTxHash !== 'string' || renewalTxHash.trim().length === 0) {
      throw new Error('Payment transaction already used or missing');
    }
    // 同一笔交易哈希的大小写和首尾空白不应被当作不同的付款再次使用。
    renewalTxHash = renewalTxHash.trim();
    const sub = this.subscriptions.get(subscriptionId);
    if (!sub) {
      throw new Error('Subscription not found');
    }
    if (sub.status === 'CANCELLED') throw new Error('Cancelled subscription cannot be renewed');
    if (this.renewingSubscriptions.has(subscriptionId)) {
      throw new Error('Subscription renewal already in progress');
    }
    const plan = this.plans.get(sub.planId)!;

    const now = Date.now();
    if (now < sub.currentPeriodEnd) throw new Error('Current subscription period has not ended');
    this.renewingSubscriptions.add(subscriptionId);
    let txKey: string | undefined;
    try {
      txKey = this.reserveVerifiedPayment(renewalTxHash, {
        subscriberAgent: sub.subscriberAgent, providerAgent: sub.providerAgent,
        planId: sub.planId, amountAtomic: plan.priceAtomic,
      });
      const periodBase = Math.max(now, sub.currentPeriodEnd);

      // 续费已经按当前套餐价格验证，订阅快照也须记录这次实际采用的价格。
      sub.priceAtomic = plan.priceAtomic;
      sub.status = 'ACTIVE';
      sub.currentPeriodStart = periodBase;
      sub.currentPeriodEnd = periodBase + plan.intervalMs;
      sub.callsConsumedThisPeriod = 0;
      sub.totalSettledAmountAtomic += plan.priceAtomic;
      sub.lastRenewalTxHash = renewalTxHash;
      this.usedPaymentTxHashes.add(txKey);

      return { ...sub };
    } finally {
      this.renewingSubscriptions.delete(subscriptionId);
      if (txKey) this.pendingPaymentTxHashes.delete(txKey);
    }
  }

  public getSubscription(subscriptionId: string): AgentSubscription | undefined {
    const sub = this.subscriptions.get(subscriptionId);
    return sub && { ...sub };
  }

  private reserveVerifiedPayment(
    txHash: string,
    payment: Readonly<{ subscriberAgent: string; providerAgent: string; planId: string; amountAtomic: bigint }>
  ): string {
    if (typeof txHash !== 'string' || !txHash) {
      throw new Error('Payment transaction already used or missing');
    }
    const txKey = txHash.toLowerCase();
    if (this.usedPaymentTxHashes.has(txKey) || this.pendingPaymentTxHashes.has(txKey)) {
      throw new Error('Payment transaction already used or missing');
    }
    // 验证回调可能重入：先预留交易哈希，失败或返回后由调用方释放。
    this.pendingPaymentTxHashes.add(txKey);
    try {
      if (!this.verifyPayment || this.verifyPayment(txHash, payment) !== true) {
        throw new Error('Subscription payment verification failed');
      }
    } catch (error) {
      this.pendingPaymentTxHashes.delete(txKey);
      throw error;
    }
    return txKey;
  }
}
