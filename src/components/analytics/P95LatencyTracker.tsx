import React from 'react';

export interface BlockLatencyMetric {
  blockNumber: number;
  propagationTimeMs: number;
  gasUsedPercent: number;
  timestamp: number;
}

export interface P95LatencyTrackerProps {
  metrics?: BlockLatencyMetric[];
  initialWindowSize?: number;
}

export const P95LatencyTracker: React.FC<P95LatencyTrackerProps> = ({
  metrics = [], initialWindowSize = 30,
}) => {
  const windowSize = Number.isInteger(initialWindowSize) && initialWindowSize > 0 ? initialWindowSize : 30;
  const observed = metrics.map((m) => m.propagationTimeMs)
    .filter((ms) => Number.isFinite(ms) && ms >= 0).slice(-windowSize).sort((a, b) => a - b);
  const count = observed.length;
  // 用差值计算中位数并按项更新均值，避免大而有限的延迟相加溢出为 Infinity。
  const midLow = count ? observed[Math.floor((count - 1) / 2)] : 0;
  const midHigh = count ? observed[Math.floor(count / 2)] : 0;
  const p50 = count ? midLow + (midHigh - midLow) / 2 : null;
  const p95 = count ? observed[Math.ceil(count * 0.95) - 1] : null;
  let avg: number | null = null;
  if (count) {
    let mean = 0;
    for (let index = 0; index < count; index++) {
      mean += (observed[index] - mean) / (index + 1);
    }
    avg = mean;
  }

  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/70 p-5">
      <h4>P95 Block Propagation Latency</h4>
      <p>Observed rolling window ({count} blocks)</p>
      {count === 0 ? <p>No observations</p> : (
        <div className="grid grid-cols-3 gap-4 pt-4">
          <p>P50 Median: {p50} ms</p>
          <p>Mean Average: {avg === null ? '—' : `${avg.toFixed(2)} ms`}</p>
          <p>P95 Quantile: {p95} ms</p>
        </div>
      )}
    </div>
  );
};

export default P95LatencyTracker;
