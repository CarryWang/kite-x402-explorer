export interface SettlementLatencyMetric {
  serviceName: string;
  endpointPath: string;
  step1ProbeMs: number;
  step2SigningMs: number;
  step3SettlementMs: number;
  totalRoundtripMs: number;
  timestamp: number;
  success: boolean;
}

export interface ServicePerformanceSummary {
  serviceName: string;
  sampleCount: number;
  avgProbeMs: number;
  avgSigningMs: number;
  avgSettlementMs: number;
  avgTotalMs: number;
  successRate: number;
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

export class ProtocolPerformanceTracker {
  private metrics: SettlementLatencyMetric[] = [];
  private readonly maxSamples: number;

  constructor(maxSamples: number = 50) {
    if (!Number.isSafeInteger(maxSamples) || maxSamples < 1) throw new Error('Sample capacity must be a positive safe integer');
    this.maxSamples = maxSamples;
  }

  public recordMetric(metric: SettlementLatencyMetric): void {
    // 非法采样会污染所有平均值，必须在写入历史前拒绝。
    const latencies = [
      metric.step1ProbeMs,
      metric.step2SigningMs,
      metric.step3SettlementMs,
      metric.totalRoundtripMs,
    ];
    if (!latencies.every((value) => Number.isFinite(value) && value >= 0)) {
      throw new Error('Performance latencies must be finite non-negative numbers');
    }
    if (!Number.isFinite(metric.timestamp) || metric.timestamp < 0) {
      throw new Error('Performance timestamp must be a finite non-negative number');
    }
    // 保留采样时的观测值，调用方复用对象不能回写历史性能数据。
    this.metrics.push({ ...metric });
    if (this.metrics.length > this.maxSamples) {
      this.metrics.shift();
    }
  }

  public getSummary(serviceName?: string): ServicePerformanceSummary | null {
    const list = serviceName
      ? this.metrics.filter((m) => m.serviceName === serviceName)
      : this.metrics;

    if (list.length === 0) {
      return null;
    }

    const total = list.length;
    const successes = list.filter((m) => m.success).length;

    return {
      serviceName: serviceName || 'all-services',
      sampleCount: total,
      avgProbeMs: roundedMean(list.map((m) => m.step1ProbeMs)),
      avgSigningMs: roundedMean(list.map((m) => m.step2SigningMs)),
      avgSettlementMs: roundedMean(list.map((m) => m.step3SettlementMs)),
      avgTotalMs: roundedMean(list.map((m) => m.totalRoundtripMs)),
      successRate: Math.round((successes / total) * 100),
    };
  }

  public getAllMetrics(): SettlementLatencyMetric[] {
    return this.metrics.map((metric) => ({ ...metric }));
  }

  public clear(): void {
    this.metrics = [];
  }
}
