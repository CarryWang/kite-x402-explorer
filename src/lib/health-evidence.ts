import type { HealthStatusType, ServiceHealthStatus } from '../types/health.js';
import { isProbeTimestamp } from '../types/probe.js';

export const healthLabels = {
  healthy: 'Healthy',
  degraded: 'Degraded',
  down: 'Service error',
  unavailable: 'Probe unavailable',
  stale: 'Stale',
  unprobed: 'Unchecked',
} satisfies Record<HealthStatusType, string>;

// Two missed checks at the longest refresh interval. Pausing polling still ages observations.
export const OBSERVATION_TTL_MS = 120_000;
const CLOCK_SKEW_MS = 5_000; // The server timestamps responses using its own clock.

export function currentLatency(health?: ServiceHealthStatus | null): number | null {
  if (!health || (health.status !== 'healthy' && health.status !== 'degraded')) return null;
  const { httpStatus, latencyMs } = health;
  return httpStatus !== null && Number.isInteger(httpStatus) && httpStatus >= 200 && httpStatus < 300 &&
    Number.isSafeInteger(latencyMs) && latencyMs > 0 ? latencyMs : null;
}

export function displayHealth(
  results: Record<string, ServiceHealthStatus>, directoryStale: boolean, now: number,
) {
  if (!Number.isFinite(now)) throw new RangeError('Health display clock must be a finite timestamp');
  const healthMap: Record<string, ServiceHealthStatus> = Object.create(null);
  let nextExpiry = Infinity;
  for (const [name, health] of Object.entries(results)) {
    if (health.status === 'unavailable' || health.status === 'unprobed') {
      healthMap[name] = health;
      continue;
    }
    const checked = Date.parse(health.lastCheckedAt);
    if (!isProbeTimestamp(health.lastCheckedAt) || checked > now + CLOCK_SKEW_MS) {
      healthMap[name] = {...health, status: 'unavailable', details: 'Invalid probe timestamp'};
      continue;
    }
    const expires = checked + OBSERVATION_TTL_MS;
    if (directoryStale || now >= expires) {
      healthMap[name] = {...health, status: 'stale', details: directoryStale
        ? 'The directory snapshot is stale. Refresh the directory before relying on this result.'
        : 'This observation is at least two minutes old. Re-probe to check the service.'};
    } else {
      nextExpiry = Math.min(nextExpiry, expires);
      healthMap[name] = health;
    }
  }
  return {healthMap, nextExpiry};
}
