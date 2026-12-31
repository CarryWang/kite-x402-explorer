/**
 * Agent Service Level Agreement (SLA) Oracle & Automated Slashing Protocol
 *
 * Provides real-time decentralized heartbeat tracking, rolling latency evaluations,
 * and automated slashing penalty enforcement for autonomous AI agent services.
 */

export interface SLASpec {
  provider: string;
  serviceId: string;
  minUptimePercent: number;      // e.g. 99.5%
  maxP95LatencyMs: number;       // e.g. 800ms
  maxErrorRatePercent: number;    // e.g. 1.0%
  stakedCollateralKite: number;   // e.g. 1000 KITE
  penaltyPerBreachKite: number;   // e.g. 50 KITE
}

export interface AgentHeartbeat {
  agentAddress: string;
  serviceId: string;
  timestamp: number;
  blockNumber: number;
  latencyMs: number;
  statusCode: number;
  signature: string;
}

export interface SLAMetricSnapshot {
  serviceId: string;
  totalPings: number;
  successfulPings: number;
  failedPings: number;
  uptimePercent: number;
  avgLatencyMs: number;
  p95LatencyMs: number;
  isCompliant: boolean;
  lastUpdated: number;
}

export interface SLAViolationPenalty {
  penaltyId: string;
  serviceId: string;
  provider: string;
  violationReason: 'UPTIME_BREACH' | 'LATENCY_EXCEEDED' | 'ERROR_RATE_HIGH';
  slashedAmountKite: number;
  remainingCollateralKite: number;
  timestamp: number;
  refundPoolAllocatedKite: number;
}

export interface SLARefundVoucher {
  voucherId: string;
  recipientCaller: string;
  serviceId: string;
  breachPenaltyId: string;
  rebateAmountKite: number;
  issuedAt: number;
  isRedeemed: boolean;
}

/**
 * Mean of finite non-negative samples, rounded to the nearest millisecond.
 * Large but finite samples can overflow a plain sum to Infinity, so the
 * fallback averages the samples scaled by the largest one.
 */
function roundedMean(values: readonly number[]): number {
  const sum = values.reduce((total, value) => total + value, 0);
  if (Number.isFinite(sum)) return Math.round(sum / values.length);
  // Scale by the largest sample so the accumulated sum stays finite.
  const scale = Math.max(...values);
  const scaledSum = values.reduce((total, value) => total + value / scale, 0);
  return Math.round((scaledSum / values.length) * scale);
}

// Scale the bounded integer count before division so 7/100 does not exceed 7%.
function percentage(count: number, total: number): number {
  return (count * 100) / total;
}

export class AgentSLAOracle {
  private slaConfigs: Map<string, SLASpec> = new Map();
  private heartbeats: Map<string, AgentHeartbeat[]> = new Map();
  private heartbeatVersions: Map<string, number> = new Map();
  private slashedVersions: Map<string, number> = new Map();
  private penalties: SLAViolationPenalty[] = [];
  private refundVouchers: Map<string, SLARefundVoucher> = new Map();
  private allocatedRefunds: Map<string, number> = new Map();

  /**
   * Registers or updates an SLA specification for an agent service.
   */
  public registerSLASpec(spec: SLASpec): void {
    if (!spec || typeof spec !== 'object') {
      throw new TypeError('SLA spec must be an object');
    }
    if (typeof spec.provider !== 'string' || spec.provider.trim() === '' ||
        typeof spec.serviceId !== 'string' || spec.serviceId.trim() === '') {
      throw new Error('SLA provider and serviceId must be non-empty strings');
    }
    if (!Number.isFinite(spec.minUptimePercent) || spec.minUptimePercent < 0 || spec.minUptimePercent > 100 ||
        !Number.isFinite(spec.maxP95LatencyMs) || spec.maxP95LatencyMs < 0 ||
        !Number.isFinite(spec.maxErrorRatePercent) || spec.maxErrorRatePercent < 0 || spec.maxErrorRatePercent > 100) {
      throw new RangeError('SLA thresholds must use finite percentages from 0 to 100 and a non-negative latency limit');
    }
    if (!Number.isFinite(spec.stakedCollateralKite) || spec.stakedCollateralKite < 0 ||
        !Number.isFinite(spec.penaltyPerBreachKite) || spec.penaltyPerBreachKite < 0) {
      throw new RangeError('SLA collateral and breach penalty must be finite non-negative numbers');
    }
    this.slaConfigs.set(spec.serviceId, { ...spec });
    if (!this.heartbeats.has(spec.serviceId)) {
      this.heartbeats.set(spec.serviceId, []);
    }
  }

  /**
   * Records an authenticated telemetry heartbeat ping.
   */
  public recordHeartbeat(ping: AgentHeartbeat): void {
    if (!ping || typeof ping !== 'object') {
      throw new TypeError('Heartbeat must be an object');
    }
    if (typeof ping.serviceId !== 'string' || ping.serviceId.trim() === '') {
      throw new Error('Heartbeat serviceId must be a non-empty string');
    }
    if (typeof ping.latencyMs !== 'number' || !Number.isFinite(ping.latencyMs) || ping.latencyMs < 0) {
      throw new RangeError('Heartbeat latency must be a finite non-negative number');
    }
    if (!Number.isInteger(ping.statusCode) || ping.statusCode < 100 || ping.statusCode > 599) {
      throw new RangeError('Heartbeat status code must be an integer between 100 and 599');
    }
    if (!Number.isSafeInteger(ping.timestamp) || ping.timestamp < 0 ||
        !Number.isSafeInteger(ping.blockNumber) || ping.blockNumber < 0) {
      throw new RangeError('Heartbeat timestamp and block number must be non-negative safe integers');
    }
    const list = this.heartbeats.get(ping.serviceId) || [];
    // 保留观测时的记录，调用方复用对象不能改写历史 SLA 计算依据。
    list.push({ ...ping });
    // Keep last 1000 pings for rolling window analysis
    if (list.length > 1000) {
      list.shift();
    }
    this.heartbeats.set(ping.serviceId, list);
    this.heartbeatVersions.set(ping.serviceId, (this.heartbeatVersions.get(ping.serviceId) ?? 0) + 1);
  }

  /**
   * Computes a rolling SLA compliance snapshot.
   */
  public evaluateSLAMetrics(serviceId: string): SLAMetricSnapshot {
    const pings = this.heartbeats.get(serviceId) || [];
    const spec = this.slaConfigs.get(serviceId);

    if (pings.length === 0) {
      return {
        serviceId,
        totalPings: 0,
        successfulPings: 0,
        failedPings: 0,
        uptimePercent: 100,
        avgLatencyMs: 0,
        p95LatencyMs: 0,
        isCompliant: true,
        lastUpdated: Date.now(),
      };
    }

    const totalPings = pings.length;
    const successfulPings = pings.filter((p) => p.statusCode >= 200 && p.statusCode < 400).length;
    const failedPings = totalPings - successfulPings;
    const uptimePercent = percentage(successfulPings, totalPings);

    const latencies = pings.map((p) => p.latencyMs).sort((a, b) => a - b);
    const avgLatencyMs = roundedMean(latencies);
    const p95Idx = Math.min(Math.ceil(latencies.length * 0.95) - 1, latencies.length - 1);
    const p95LatencyMs = latencies[p95Idx];

    let isCompliant = true;
    if (spec) {
      if (uptimePercent < spec.minUptimePercent) isCompliant = false;
      if (p95LatencyMs > spec.maxP95LatencyMs) isCompliant = false;
      const errorRate = percentage(failedPings, totalPings);
      if (errorRate > spec.maxErrorRatePercent) isCompliant = false;
    }

    return {
      serviceId,
      totalPings,
      successfulPings,
      failedPings,
      uptimePercent: Number(uptimePercent.toFixed(2)),
      avgLatencyMs,
      p95LatencyMs,
      isCompliant,
      lastUpdated: Date.now(),
    };
  }

  /**
   * Checks compliance and triggers automated slashing when SLA is breached.
   */
  public evaluateAndSlash(serviceId: string): SLAViolationPenalty | null {
    const spec = this.slaConfigs.get(serviceId);
    if (!spec) return null;

    const metrics = this.evaluateSLAMetrics(serviceId);
    if (metrics.isCompliant || metrics.totalPings < 10) {
      return null;
    }
    // 每份证据最多执行一次罚没；重复轮询同一批心跳不能反复扣除抵押金。
    const version = this.heartbeatVersions.get(serviceId) ?? 0;
    if (this.slashedVersions.get(serviceId) === version) {
      return null;
    }

    let reason: SLAViolationPenalty['violationReason'] = 'UPTIME_BREACH';
    if (percentage(metrics.successfulPings, metrics.totalPings) < spec.minUptimePercent) {
      reason = 'UPTIME_BREACH';
    } else if (metrics.p95LatencyMs > spec.maxP95LatencyMs) {
      reason = 'LATENCY_EXCEEDED';
    } else {
      reason = 'ERROR_RATE_HIGH';
    }

    const slashAmount = Math.min(spec.penaltyPerBreachKite, spec.stakedCollateralKite);
    spec.stakedCollateralKite -= slashAmount;
    this.slaConfigs.set(serviceId, spec);

    const penalty: SLAViolationPenalty = {
      penaltyId: `sla-pen-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      serviceId,
      provider: spec.provider,
      violationReason: reason,
      slashedAmountKite: slashAmount,
      remainingCollateralKite: spec.stakedCollateralKite,
      timestamp: Date.now(),
      refundPoolAllocatedKite: slashAmount * 0.8, // 80% to caller refund pool, 20% protocol burn
    };

    this.penalties.push(penalty);
    this.slashedVersions.set(serviceId, version);
    return { ...penalty };
  }

  /**
   * Issues a compensation refund voucher for callers who suffered from a degraded SLA invocation.
   */
  public issueCallerRefund(
    recipientCaller: string,
    serviceId: string,
    penaltyId: string,
    rebateAmountKite: number
  ): SLARefundVoucher {
    // 空白或非字符串收款方无法兑付，也会永久占用该罚没记录的赔付池额度。
    if (typeof recipientCaller !== 'string' || recipientCaller.trim() === '') {
      throw new Error('Refund recipient must be a non-empty string');
    }
    const penalty = this.penalties.find((entry) => entry.penaltyId === penaltyId);
    const allocated = this.allocatedRefunds.get(penaltyId) ?? 0;
    // 签发即占用赔付池；兑换只改变凭券状态，不能重新释放已经承诺给调用方的额度。
    if (!penalty || penalty.serviceId !== serviceId || !Number.isFinite(rebateAmountKite) ||
        rebateAmountKite <= 0 || !Number.isFinite(allocated + rebateAmountKite) ||
        rebateAmountKite > penalty.refundPoolAllocatedKite - allocated) {
      throw new Error('Refund must reference the matching penalty and remain within its available pool');
    }
    const voucher: SLARefundVoucher = {
      voucherId: `sla-vouch-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      recipientCaller,
      serviceId,
      breachPenaltyId: penaltyId,
      rebateAmountKite,
      issuedAt: Date.now(),
      isRedeemed: false,
    };
    this.refundVouchers.set(voucher.voucherId, voucher);
    this.allocatedRefunds.set(penaltyId, allocated + rebateAmountKite);
    return { ...voucher };
  }

  /**
   * Redeems an issued SLA compensation voucher.
   */
  public redeemVoucher(voucherId: string): boolean {
    const voucher = this.refundVouchers.get(voucherId);
    if (!voucher || voucher.isRedeemed) return false;
    voucher.isRedeemed = true;
    this.refundVouchers.set(voucherId, voucher);
    return true;
  }

  public getPenalties(): SLAViolationPenalty[] {
    return this.penalties.map((penalty) => ({ ...penalty }));
  }

  public getVouchersForCaller(caller: string): SLARefundVoucher[] {
    // 查询返回独立快照，外部不能重置内部的已兑换状态。
    return Array.from(this.refundVouchers.values()).filter((v) => v.recipientCaller === caller).map((v) => ({ ...v }));
  }
}

export const globalSLAOracle = new AgentSLAOracle();
