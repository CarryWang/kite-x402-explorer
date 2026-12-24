import { useEffect, useMemo, useReducer } from 'react';
import { displayHealth } from '../../lib/health-evidence.js';
import type { ServiceHealthStatus } from '../../types/health.js';

function expiryDelay(nextExpiry: number, now: number): number | null {
  if (!Number.isFinite(nextExpiry)) return null;
  return Math.max(0, nextExpiry - now);
}

// One timer for the directory and the open dialog. Never overwrite cached evidence or start a probe.
export function useDisplayedHealth(results: Record<string, ServiceHealthStatus>, directoryStale: boolean) {
  const [revision, refresh] = useReducer(value => value + 1, 0);
  const {healthMap, nextExpiry} = useMemo(
    () => displayHealth(results, directoryStale, Date.now()),
    [results, directoryStale, revision],
  );
  useEffect(() => {
    const delay = expiryDelay(nextExpiry, Date.now());
    if (delay === null) return;
    const timer = window.setTimeout(refresh, delay);
    return () => window.clearTimeout(timer);
  }, [nextExpiry, revision]);
  return healthMap;
}
