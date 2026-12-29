import type { ServiceManifest } from '../types/service.js';
import type { ServiceHealthStatus } from '../types/health.js';
import { OUTBOUND_TIMEOUT_MS, REGISTRY_REFRESH_TIMEOUT_MS } from './probe-timeouts.js';
import {isProbeResult, isProbeTimestamp} from '../types/probe.js';

// v1 mapped both probe errors and observed endpoint failures to 'down'.
const HEALTH_CACHE_KEY = 'kite_x402_health_cache_v2';
const MAX_CONCURRENT_PROBES = 4;
const waitingForSlot: (() => void)[] = [];
let activeProbes = 0;
type CachedHealth = ServiceHealthStatus & {targetKey: string};
type HealthMap = Record<string, CachedHealth>;
type DirectorySource = 'demo' | 'official' | null;
const EXPECTED_ASSETS: Record<string,string> = {
  'eip155:2368':'0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A',
  'eip155:2366':'0x7aB6f3ed87C42eF0aDb67Ed95090f8bF5240149e',
};

export function healthTargetKey(service: ServiceManifest, source: DirectorySource): string {
  return JSON.stringify([source, service.name, service.base_url ?? '', service.network]);
}

function probeEndpoint(service: ServiceManifest): string {
  return service.base_url ? new URL('/healthz', service.base_url).href : '/healthz';
}

function observedStatus(verified: boolean, latencyMs: number): 'healthy' | 'degraded' {
  return verified && latencyMs < 750 ? 'healthy' : 'degraded';
}

/** Failed or unverified probes never become successful simulated observations. */
export async function probeServiceHealth(
  service: ServiceManifest,
  signal?: AbortSignal,
  source: DirectorySource = null,
): Promise<ServiceHealthStatus> {
  signal?.throwIfAborted();
  if (activeProbes >= MAX_CONCURRENT_PROBES) {
    await new Promise<void>((resolve, reject) => {
      const resume = () => {
        signal?.removeEventListener('abort', cancel);
        resolve();
      };
      const cancel = () => {
        waitingForSlot.splice(waitingForSlot.indexOf(resume), 1);
        reject(signal?.reason);
      };
      waitingForSlot.push(resume);
      signal?.addEventListener('abort', cancel, {once:true});
    });
  } else {
    activeProbes++;
  }
  try {
    signal?.throwIfAborted();
    // Only Demo can skip registry work. Health and facilitator requests run in parallel.
    const registryMs = source === 'demo' ? 0 : REGISTRY_REFRESH_TIMEOUT_MS;
    return await requestProbe(service, registryMs + OUTBOUND_TIMEOUT_MS + 1_500, signal);
  } finally {
    const next = waitingForSlot.shift();
    if (next) next();
    else activeProbes--;
  }
}

async function requestProbe(service: ServiceManifest, timeoutMs: number, signal?: AbortSignal): Promise<ServiceHealthStatus> {
  const started = performance.now();
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, {once:true});
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const base = {serviceName:service.name, networkMatched:false, assetMatched:false,
    facilitatorReachable:false, lastCheckedAt:new Date().toISOString(),
    endpointChecked:'/healthz'};
  let failedHttpStatus: number | null = null;
  try {
    base.endpointChecked = probeEndpoint(service);
    const response = await fetch('/api/probe/' + encodeURIComponent(service.name), {
      headers:{Accept:'application/json'}, signal:controller.signal,
    });
    if (!response.ok) {
      failedHttpStatus = response.status;
      const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
      if (contentType !== 'application/json' && !contentType?.endsWith('+json')) {
        controller.abort();
        return {...base,status:'unavailable',httpStatus:response.status,
          latencyMs:Math.max(1,Math.round(performance.now()-started)),
          details:'Probe failed with HTTP ' + response.status};
      }
    }
    const data: unknown = await response.json();
    const latencyMs = Math.max(1,Math.round(performance.now()-started));
    if (!isProbeResult(data) || data.serviceName !== service.name ||
        (data.kind === 'observed' && data.endpoint !== base.endpointChecked)) {
      return {...base,status:'unavailable',httpStatus:response.status,latencyMs,
        details:response.ok ? 'Invalid or mismatched probe result' : 'Probe failed with HTTP ' + response.status};
    }
    if (data.kind === 'unavailable') return {...base,status:'unavailable',httpStatus:response.status,latencyMs,
      lastCheckedAt:data.checkedAt,details:'Probe unavailable: ' + data.reason.replaceAll('_',' ')};
    if (data.httpStatus < 200 || data.httpStatus >= 300) {
      return {...base,status:'down',httpStatus:data.httpStatus,latencyMs,lastCheckedAt:data.checkedAt,
        details:'Service returned HTTP ' + data.httpStatus};
    }
    if (!response.ok) {
      return {...base,status:'unavailable',httpStatus:response.status,latencyMs,
        details:'Probe failed with HTTP ' + response.status};
    }
    const networkMatched = data.network === service.network && data.networkMatched === true;
    const assetMatched = typeof data.asset === 'string' &&
      data.asset.toLowerCase() === EXPECTED_ASSETS[service.network]?.toLowerCase() && data.assetMatched === true;
    const facilitatorReachable = data.facilitatorReachable === true;
    const healthy = networkMatched && assetMatched && facilitatorReachable;
    const status = observedStatus(healthy, latencyMs);
    return {...base,status,latencyMs,
      httpStatus:data.httpStatus,lastCheckedAt:data.checkedAt,networkMatched,assetMatched,facilitatorReachable,
      details:healthy ? (status === 'healthy' ? 'Live service and facilitator checks passed' : 'Live checks passed with high latency')
        : 'Live network, asset or facilitator verification is missing or failed'};
  } catch {
    // A caller cancellation is not a probe result; propagate it after cleanup.
    signal?.throwIfAborted();
    return {...base,status:'unavailable',httpStatus:failedHttpStatus,latencyMs:Math.max(1,Math.round(performance.now()-started)),
      details:failedHttpStatus === null ? 'Live probe unavailable, invalid or timed out' : 'Probe failed with HTTP ' + failedHttpStatus};
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

/**
 * Shares the browser limit with individual probes and only schedules one item per worker.
 * Only batches with a known directory source can populate the session cache.
 */
export async function batchProbeServices(
  services: ServiceManifest[],
  signal?: AbortSignal,
  source: DirectorySource = null,
): Promise<Record<string, ServiceHealthStatus>> {
  signal?.throwIfAborted();
  const snapshot = services.map(service => ({...service}));
  const owner = Symbol();
  if (source) {
    cacheOwner = owner;
    cacheHealthMap(owner, getCachedHealthMap(snapshot, source));
  }
  const entries = snapshot.entries();
  const results: CachedHealth[] = [];
  const workers = Array.from({length:Math.min(MAX_CONCURRENT_PROBES, snapshot.length)}, async () => {
    for (const [index, service] of entries) {
      const result = await probeServiceHealth(service, signal, source);
      results[index] = {...result, targetKey: healthTargetKey(service, source)};
    }
  });
  await Promise.all(workers);
  signal?.throwIfAborted();
  const healthMap = Object.fromEntries(results.map(item => [item.serviceName, item]));
  if (source) cacheHealthMap(owner, healthMap);
  return healthMap;
}

function isCachedHealthStatus(service: ServiceManifest, source: DirectorySource, value: unknown): value is CachedHealth {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  if (entry.serviceName !== service.name || entry.targetKey !== healthTargetKey(service, source)) return false;
  try {
    if (entry.endpointChecked !== probeEndpoint(service)) return false;
  } catch {
    return false;
  }
  const code = entry.httpStatus;
  if (code !== null && (typeof code !== 'number' || !Number.isInteger(code) || code < 100 || code > 599)) return false;
  if (typeof entry.latencyMs !== 'number' || !Number.isSafeInteger(entry.latencyMs) || entry.latencyMs < 1 ||
      typeof entry.networkMatched !== 'boolean' || typeof entry.assetMatched !== 'boolean' ||
      typeof entry.facilitatorReachable !== 'boolean' ||
      !isProbeTimestamp(entry.lastCheckedAt) ||
      (entry.details !== undefined && typeof entry.details !== 'string')) return false;
  if (entry.status === 'unavailable' || entry.status === 'down') {
    if (entry.networkMatched || entry.assetMatched || entry.facilitatorReachable) return false;
    return entry.status === 'unavailable' || (code !== null && (code < 200 || code >= 300));
  }
  const verified = entry.networkMatched && entry.assetMatched && entry.facilitatorReachable;
  return code !== null && code >= 200 && code < 300 && entry.status === observedStatus(verified, entry.latencyMs);
}

// Standalone batches and page controllers share one session entry. Only the
// most recent writer can persist results, even if an old transport ignores abort.
let cacheOwner: symbol;
function cacheHealthMap(owner: symbol, healthMap: HealthMap): void {
  if (owner !== cacheOwner) return;
  try {
    sessionStorage.setItem(HEALTH_CACHE_KEY, JSON.stringify(healthMap));
  } catch {
    // A full storage quota can prevent a rewrite while still allowing eviction.
    try { sessionStorage.removeItem(HEALTH_CACHE_KEY); } catch { /* Storage disabled. */ }
  }
}

/* Never expose a stored observation until its directory and probe target are known. */
export function getCachedHealthMap(services: readonly ServiceManifest[], source: DirectorySource): HealthMap {
  if (!source) return {};
  try {
    const raw = sessionStorage.getItem(HEALTH_CACHE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    const entries: [string, CachedHealth][] = [];
    for (const service of services) {
      if (!Object.hasOwn(parsed, service.name)) continue;
      const entry = (parsed as Record<string, unknown>)[service.name];
      if (isCachedHealthStatus(service, source, entry)) entries.push([service.name, entry]);
    }
    return Object.fromEntries(entries);
  } catch {
    return {};
  }
}

/** 页面内共享刷新顺序，批次和单项重查不能各自覆盖更新的观测。 */
export function createHealthRefreshController(
  onChange: (health: HealthMap, probing: boolean) => void,
) {
  let health: HealthMap = {};
  let active = true;
  let batch: AbortController | null = null;
  let source: DirectorySource = null;
  let targets: Map<string, string> | null = null;
  const owner = Symbol();
  const requests = new Map<string, AbortController>();
  const cancelRequests = () => {
    batch?.abort();
    for (const request of requests.values()) {
      if (request !== batch) request.abort();
    }
    requests.clear();
  };
  const publish = () => onChange(health, batch !== null);
  const accept = (service: ServiceManifest, token: AbortController, result: ServiceHealthStatus) => {
    const key = healthTargetKey(service, source);
    if (!active || token.signal.aborted || requests.get(service.name) !== token ||
        targets?.get(service.name) !== key || result.serviceName !== service.name) return false;
    requests.delete(service.name);
    health = {...health, [service.name]: {...result, targetKey: key}};
    return true;
  };

  return {
    async refreshAll(
      services: ServiceManifest[],
      options: {source: DirectorySource; coalesce?: boolean; onlyIfChanged?: boolean} = {source: 'demo'},
    ): Promise<void> {
      if (!active) return;
      source = options.source;
      const snapshot = services.map(service => ({...service}));
      const nextTargets = new Map(snapshot.map(service => [service.name, healthTargetKey(service, source)]));
      // Directory polls update metadata independently. Timed and manual runs can
      // recheck the same targets once the previous batch has finished.
      const skipUnchanged = options.onlyIfChanged || (options.coalesce && batch !== null);
      const unchanged = targets?.size === nextTargets.size &&
        snapshot.every(service => targets?.get(service.name) === nextTargets.get(service.name));
      if (skipUnchanged && unchanged) return;
      cancelRequests();
      cacheOwner = owner;
      if (!unchanged) {
        // Hydrate once. A reload during a slow replacement must not revive removed observations.
        health = targets === null ? getCachedHealthMap(snapshot, source) :
          Object.fromEntries(Object.entries(health).filter(([name, result]) => result.targetKey === nextTargets.get(name)));
        cacheHealthMap(owner, source ? health : {});
        targets = nextTargets;
      }
      const token = new AbortController();
      batch = token;
      for (const service of snapshot) requests.set(service.name, token);
      publish();
      try {
        const observations = await Promise.all(snapshot.map(service => probeServiceHealth(service, token.signal, source)));
        if (!active || batch !== token) return;
        observations.forEach((result, index) => accept(snapshot[index], token, result));
        if (source) cacheHealthMap(owner, health);
      } catch (error) {
        if (!token.signal.aborted) throw error;
      } finally {
        // 较早批次结束不能撤销较新批次的忙碌状态，也不能在卸载后更新页面。
        if (active && batch === token) {
          batch = null;
          publish();
        }
      }
    },
    async refreshOne(service: ServiceManifest): Promise<void> {
      const snapshot = {...service};
      if (!active || targets?.get(snapshot.name) !== healthTargetKey(snapshot, source)) return;
      // A manual check supersedes only its own service, never the rest of a batch.
      const previous = requests.get(snapshot.name);
      if (previous !== batch) previous?.abort();
      const request = new AbortController();
      requests.set(snapshot.name, request);
      cacheOwner = owner;
      try {
        const result = await probeServiceHealth(snapshot, request.signal, source);
        if (accept(snapshot, request, result)) {
          if (source) cacheHealthMap(owner, health);
          publish();
        }
      } catch (error) {
        if (!request.signal.aborted) throw error;
      }
    },
    dispose(): void {
      active = false;
      cancelRequests();
      batch = null;
    },
  };
}
