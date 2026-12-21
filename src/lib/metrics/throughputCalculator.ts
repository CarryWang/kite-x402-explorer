export interface SettlementEvent {
  timestampMs: number;
}

export interface ThroughputStats {
  tps: number;
  sampleCount: number;
}

export class ThroughputCalculator {
  private events: SettlementEvent[] = [];

  constructor(private readonly windowMs: number = 60000) {
    const windowSeconds = windowMs / 1000;
    if (!Number.isFinite(windowMs) || windowMs <= 0 ||
        !Number.isFinite(windowSeconds) || windowSeconds <= 0 || !Number.isFinite(1 / windowSeconds)) {
      throw new RangeError('windowMs must be positive and finite with a representable seconds window');
    }
  }

  public recordEvent(timestampMs: number): void {
    if (!Number.isFinite(timestampMs) || timestampMs < 0) throw new RangeError('timestampMs must be non-negative and finite');
    this.events.push({ timestampMs });
  }

  public getStats(nowMs: number = Date.now()): ThroughputStats {
    if (!Number.isFinite(nowMs) || nowMs < 0) throw new RangeError('nowMs must be non-negative and finite');
    const cutoff = nowMs - this.windowMs;
    // 提前查询只排除未来事件，不删除它们；只有超过窗口的旧事件才清理。
    this.events = this.events.filter((e) => e.timestampMs >= cutoff);
    const sampleCount = this.events.filter((e) => e.timestampMs <= nowMs).length;
    return { tps: sampleCount / (this.windowMs / 1000), sampleCount };
  }
}

export default ThroughputCalculator;
