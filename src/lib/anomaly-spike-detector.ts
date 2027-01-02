/**
 * Payment Transaction Anomaly and Volume Spike Detector
 * Detects sudden volume surges, flash spikes, and failure rate anomalies in real-time.
 *
 * The detector keeps a bounded sliding window of recent observations and compares each
 * new sample against the mean and standard deviation of that window. Alerts are
 * produced synchronously by {@link AnomalySpikeDetector.recordObservation} and are
 * based on both the volume z-score and the observed failure rate.
 */

/**
 * A single point-in-time volume sample used to build the rolling baseline.
 */
export interface VolumeObservation {
  /** Epoch timestamp (in milliseconds) of the observation. */
  timestamp: number;
  /** Total payment volume in USD for the observation interval. Must be non-negative. */
  volumeUsd: number;
  /** Fraction of failed transactions in the interval, in the range 0.0 to 1.0. */
  failureRate: number; // 0.0 to 1.0
}

/**
 * Result of evaluating a single observation against the rolling baseline.
 */
export interface AnomalyAlert {
  /** Whether the observation was classified as anomalous. */
  isAnomaly: boolean;
  /**
   * Escalating severity of the alert. `LOW` means no anomaly was detected;
   * `MEDIUM`, `HIGH`, and `CRITICAL` indicate increasing confidence or impact.
   */
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  /** Volume in USD of the observation that was evaluated. */
  currentVolumeUsd: number;
  /** Rolling mean volume in USD of the baseline window, rounded to 2 decimals. */
  movingAverageUsd: number;
  /**
   * Standardized deviation of the current volume from the rolling mean,
   * rounded to 2 decimals. Zero when no baseline was available.
   */
  zScore: number;
  /** Human-readable explanation, present only when `isAnomaly` is true. */
  reason?: string;
}

/**
 * Sliding-window anomaly detector for payment volume and failure rates.
 *
 * @example
 * ```ts
 * const detector = new AnomalySpikeDetector(20, 2.5);
 * const alert = detector.recordObservation({ timestamp: Date.now(), volumeUsd: 1200, failureRate: 0.02 });
 * if (alert.isAnomaly) {
 *   console.warn(alert.severity, alert.reason);
 * }
 * ```
 */

/**
 * Mean of finite non-negative samples.
 * Large but finite samples can overflow a plain sum to Infinity.
 * Keep the sum-then-divide result whenever that sum is finite.
 */
function stableMean(values: readonly number[]): number {
  const sum = values.reduce((total, value) => total + value, 0);
  if (Number.isFinite(sum)) return sum / values.length;
  const scale = Math.max(...values);
  if (scale === 0) return 0;
  const scaledSum = values.reduce((total, value) => total + value / scale, 0);
  return (scaledSum / values.length) * scale;
}

/**
 * Population standard deviation, matching the previous sqrt of the mean
 * squared deviation. Squared deviations of large finite samples can overflow,
 * so the fallback scales the deviations by the largest sample.
 */
function stableStdDev(values: readonly number[], mean: number): number {
  const variance = values.reduce((total, value) => total + Math.pow(value - mean, 2), 0) / values.length;
  if (Number.isFinite(variance)) return Math.sqrt(variance);
  const scale = Math.max(...values, Math.abs(mean));
  if (!(scale > 0) || !Number.isFinite(scale)) return Math.sqrt(variance);
  const scaledVariance = values.reduce((total, value) => total + Math.pow((value - mean) / scale, 2), 0) / values.length;
  return Math.sqrt(scaledVariance) * scale;
}

/** Round to 2 decimals without overflowing when value * 100 is not finite. */
function round2(value: number): number {
  if (!Number.isFinite(value) || Math.abs(value) >= Number.MAX_SAFE_INTEGER) return value;
  return Math.round(value * 100) / 100;
}

export class AnomalySpikeDetector {
  private history: VolumeObservation[] = [];
  private readonly windowSize: number;
  private readonly zScoreThreshold: number;

  /**
   * Creates a new detector with a bounded rolling baseline.
   *
   * @param windowSize Maximum number of recent observations retained as the baseline.
   *   Must be a positive safe integer. Defaults to 20.
   * @param zScoreThreshold Minimum z-score required to flag a volume spike.
   *   Must be a non-negative finite number. Defaults to 2.5.
   * @throws {RangeError} If `windowSize` is not a positive safe integer or
   *   `zScoreThreshold` is not a non-negative finite number.
   */
  constructor(windowSize: number = 20, zScoreThreshold: number = 2.5) {
    // 保留有限历史及合法阈值，否则历史上限和异常判定会静默失效。
    if (!Number.isSafeInteger(windowSize) || windowSize <= 0 || !Number.isFinite(zScoreThreshold) || zScoreThreshold < 0) {
      throw new RangeError('History capacity must be a positive safe integer and threshold nonnegative finite');
    }
    this.windowSize = windowSize;
    this.zScoreThreshold = zScoreThreshold;
  }

  /**
   * Evaluates a new observation against the current baseline, appends it to the
   * rolling history, and returns the resulting alert.
   *
   * Volume anomalies are evaluated once the history holds at least
   * `min(5, windowSize)` observations. A z-score at or above the configured
   * threshold marks the observation as anomalous, with severity escalating at
   * z-scores of 3.0 (`HIGH`) and 4.0 (`CRITICAL`). Independently, a failure rate
   * above 0.5 marks the observation as anomalous (`MEDIUM`), and above 0.8 as
   * `CRITICAL`.
   *
   * The observation is copied before being stored, so later mutation of the
   * caller's object cannot alter the baseline history.
   *
   * @param obs The observation to evaluate. `volumeUsd` must be non-negative and
   *   `failureRate` must be within 0.0 to 1.0; all numeric fields must be finite.
   * @returns The alert describing the anomaly status, severity, and baseline stats.
   * @throws {Error} If any field of `obs` is invalid.
   */
  public recordObservation(obs: VolumeObservation): AnomalyAlert {
    if (!obs || typeof obs !== 'object' || Array.isArray(obs)) {
      throw new Error('Invalid volume observation');
    }
    if (!Number.isFinite(obs.volumeUsd) || obs.volumeUsd < 0 ||
      !Number.isFinite(obs.failureRate) || obs.failureRate < 0 || obs.failureRate > 1 ||
      !Number.isFinite(obs.timestamp) || obs.timestamp < 0) {
      throw new Error('Invalid volume observation');
    }
    let alert: AnomalyAlert = {
      isAnomaly: false,
      severity: 'LOW',
      currentVolumeUsd: obs.volumeUsd,
      movingAverageUsd: obs.volumeUsd,
      zScore: 0,
    };

    // 小窗口容量小于 5 时仍需在填满窗口后评估，否则成交量异常检测会被静默禁用。
    if (this.history.length >= Math.min(5, this.windowSize)) {
      const volumes = this.history.map((h) => h.volumeUsd);
      const mean = stableMean(volumes);
      const stdDev = Math.max(stableStdDev(volumes, mean), mean * 0.05, 1);
      const zScore = (obs.volumeUsd - mean) / stdDev;

      alert.movingAverageUsd = round2(mean);
      alert.zScore = round2(zScore);

      if (zScore >= this.zScoreThreshold) {
        alert.isAnomaly = true;
        if (zScore >= 4.0 || obs.failureRate > 0.8) {
          alert.severity = 'CRITICAL';
          alert.reason = 'Extreme volume surge or critical failure rate detected';
        } else if (zScore >= 3.0) {
          alert.severity = 'HIGH';
          alert.reason = 'Significant volume spike exceeding standard variance';
        } else {
          alert.severity = 'MEDIUM';
          alert.reason = 'Moderate volume anomaly detected';
        }
      }
    }

    if (obs.failureRate > 0.5) {
      alert.isAnomaly = true;
      if (obs.failureRate > 0.8) {
        alert.severity = 'CRITICAL';
        alert.reason = 'Critical failure rate detected';
      } else if (alert.severity === 'LOW') {
        alert.severity = 'MEDIUM';
        alert.reason = 'Elevated failure rate detected';
      }
    }

    // 调用方后续修改采样对象不能重写历史基线。
    this.history.push({ ...obs });
    if (this.history.length > this.windowSize) {
      this.history.shift();
    }

    return alert;
  }
}
