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

export class ProtocolPerformanceTracker {
  private metrics: SettlementLatencyMetric[] = [];
  private readonly maxSamples: number;

  constructor(maxSamples: number = 50) {
    if (!Number.isSafeInteger(maxSamples) || maxSamples < 1) throw new Error('Sample capacity must be a positive safe integer');
    this.maxSamples = maxSamples;
  }

  public recordMetric(metric: SettlementLatencyMetric): void {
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

    // 有限的大延迟样本相加可能溢出为 Infinity；溢出时改用逐项均值，结果保持在输入范围内。
    const averageOf = (select: (metric: SettlementLatencyMetric) => number): number => {
      let sum = 0;
      for (const metric of list) {
        sum += select(metric);
        if (!Number.isFinite(sum)) {
          let mean = 0;
          list.forEach((item, index) => {
            mean += (select(item) - mean) / (index + 1);
          });
          return Math.round(mean);
        }
      }
      return Math.round(sum / total);
    };

    return {
      serviceName: serviceName || 'all-services',
      sampleCount: total,
      avgProbeMs: averageOf((m) => m.step1ProbeMs),
      avgSigningMs: averageOf((m) => m.step2SigningMs),
      avgSettlementMs: averageOf((m) => m.step3SettlementMs),
      avgTotalMs: averageOf((m) => m.totalRoundtripMs),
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
