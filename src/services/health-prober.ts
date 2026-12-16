import type { ServiceManifest } from '../types/service.js';
import type { ServiceHealthStatus } from '../types/health.js';
import {isProbeResult} from '../types/probe.js';

const HEALTH_CACHE_KEY = 'kite_x402_health_cache_v1';
const MAX_CONCURRENT_PROBES = 4;
const waitingForSlot: (() => void)[] = [];
let activeProbes = 0;
type HealthMap = Record<string, ServiceHealthStatus & { targetKey?: string }>;
type DirectorySource = 'demo' | 'official' | null;
const EXPECTED_ASSETS: Record<string,string> = {
  'eip155:2368':'0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A',
  'eip155:2366':'0x7aB6f3ed87C42eF0aDb67Ed95090f8bF5240149e',
};

/** Failed or unverified probes never become successful simulated observations. */
export async function probeServiceHealth(service: ServiceManifest, signal?: AbortSignal): Promise<ServiceHealthStatus> {
  signal?.throwIfAborted();
  if (activeProbes >= MAX_CONCURRENT_PROBES) {
    await new Promise<void>(resolve => waitingForSlot.push(resolve));
  } else {
    activeProbes++;
  }
  try {
    signal?.throwIfAborted();
    return await requestProbe(service, signal);
  } finally {
    const next = waitingForSlot.shift();
    if (next) next();
    else activeProbes--;
  }
}

async function requestProbe(service: ServiceManifest, signal?: AbortSignal): Promise<ServiceHealthStatus> {
  const started = performance.now();
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, {once:true});
  const timeout = setTimeout(() => controller.abort(), 4500);
  const base = {serviceName:service.name, networkMatched:false, assetMatched:false,
    facilitatorReachable:false, lastCheckedAt:new Date().toISOString(),
    endpointChecked:'/healthz'};
  let failedHttpStatus: number | null = null;
  try {
    if (service.base_url) base.endpointChecked = new URL('/healthz', service.base_url).href;
    const response = await fetch('/api/probe/' + encodeURIComponent(service.name), {
      headers:{Accept:'application/json'}, signal:controller.signal,
    });
    if (!response.ok) {
      failedHttpStatus = response.status;
      const contentType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
      if (contentType !== 'application/json' && !contentType?.endsWith('+json')) {
        controller.abort();
        return {...base,status:'down',httpStatus:response.status,
          latencyMs:Math.max(1,Math.round(performance.now()-started)),
          details:'Probe failed with HTTP ' + response.status};
      }
    }
    const data: unknown = await response.json();
    const latencyMs = Math.max(1,Math.round(performance.now()-started));
    if (!isProbeResult(data) || data.serviceName !== service.name ||
        (data.kind === 'observed' && data.endpoint !== base.endpointChecked)) {
      return {...base,status:'down',httpStatus:response.status,latencyMs,
        details:response.ok ? 'Invalid or mismatched probe result' : 'Probe failed with HTTP ' + response.status};
    }
    if (data.kind === 'unavailable') return {...base,status:'down',httpStatus:response.status,latencyMs,
      lastCheckedAt:data.checkedAt,details:'Probe unavailable: ' + data.reason.replaceAll('_',' ')};
    if (!response.ok || data.httpStatus < 200 || data.httpStatus >= 300) {
      const httpStatus = data.httpStatus >= 200 && data.httpStatus < 300 ? response.status : data.httpStatus;
      return {...base,status:'down',httpStatus,latencyMs,lastCheckedAt:data.checkedAt,
        details:'Probe failed with HTTP ' + httpStatus};
    }
    const networkMatched = data.network === service.network && data.networkMatched === true;
    const assetMatched = typeof data.asset === 'string' &&
      data.asset.toLowerCase() === EXPECTED_ASSETS[service.network]?.toLowerCase() && data.assetMatched === true;
    const facilitatorReachable = data.facilitatorReachable === true;
    const healthy = networkMatched && assetMatched && facilitatorReachable;
    return {...base,status:healthy && latencyMs < 750 ? 'healthy' : 'degraded',latencyMs,
      httpStatus:data.httpStatus,lastCheckedAt:data.checkedAt,networkMatched,assetMatched,facilitatorReachable,
      details:healthy ? (latencyMs < 750 ? 'Live service and facilitator checks passed' : 'Live checks passed with high latency')
        : 'Live network, asset or facilitator verification is missing or failed'};
  } catch {
    return {...base,status:'down',httpStatus:failedHttpStatus,latencyMs:Math.max(1,Math.round(performance.now()-started)),
      details:failedHttpStatus === null ? 'Live probe unavailable, invalid or timed out' : 'Probe failed with HTTP ' + failedHttpStatus};
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

/**
 * Shares the browser limit with individual probes and only schedules one item per worker.
 * Stores results in sessionStorage cache for fast rendering.
 */
export async function batchProbeServices(
  services: ServiceManifest[],
  signal?: AbortSignal,
): Promise<Record<string, ServiceHealthStatus>> {
  const entries = services.entries();
  const results: ServiceHealthStatus[] = [];
  const workers = Array.from({length:Math.min(MAX_CONCURRENT_PROBES, services.length)}, async () => {
    for (const [index, service] of entries) {
      results[index] = await probeServiceHealth(service, signal);
    }
  });
  await Promise.all(workers);
  signal?.throwIfAborted();
  const healthMap: Record<string, ServiceHealthStatus> = {};

  for (const item of results) {
    healthMap[item.serviceName] = item;
  }

  cacheHealthMap(healthMap);
  return healthMap;
}

function isCachedHealthStatus(name: string, value: unknown): value is ServiceHealthStatus {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  return entry.serviceName === name &&
    (entry.status === 'healthy' || entry.status === 'degraded' ||
      entry.status === 'down' || entry.status === 'unprobed') &&
    typeof entry.latencyMs === 'number' && Number.isFinite(entry.latencyMs) && entry.latencyMs >= 0 &&
    (entry.httpStatus === null || Number.isInteger(entry.httpStatus)) &&
    typeof entry.networkMatched === 'boolean' && typeof entry.assetMatched === 'boolean' &&
    typeof entry.facilitatorReachable === 'boolean' &&
    typeof entry.lastCheckedAt === 'string' && Number.isFinite(Date.parse(entry.lastCheckedAt)) &&
    typeof entry.endpointChecked === 'string' &&
    (entry.details === undefined || typeof entry.details === 'string');
}

function cacheHealthMap(healthMap: HealthMap): void {
  try { sessionStorage.setItem(HEALTH_CACHE_KEY, JSON.stringify(healthMap)); }
  catch { /* 存储被禁用时仍可展示本次观测。 */ }
}

/**
 * Retrieves valid cached health probe results from sessionStorage.
 */
export function getCachedHealthMap(): Record<string, ServiceHealthStatus> {
  try {
    const raw = sessionStorage.getItem(HEALTH_CACHE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter(([name, value]) => isCachedHealthStatus(name, value)));
  } catch {
    // ignore
  }
  return {};
}

/** 页面内共享刷新顺序，批次和单项重查不能各自覆盖更新的观测。 */
export function createHealthRefreshController(
  initial: HealthMap,
  onChange: (health: HealthMap, probing: boolean) => void,
) {
  let health = {...initial};
  let active = true;
  let batch: AbortController | null = null;
  let source: DirectorySource = null;
  let targets: Map<string, string> | null = null;
  const requests = new Map<string, symbol>();
  const targetKey = (service: ServiceManifest) =>
    JSON.stringify([source, service.name, service.base_url ?? '', service.network]);
  const publish = () => onChange(health, batch !== null);
  const accept = (service: ServiceManifest, token: symbol, result: ServiceHealthStatus) => {
    if (!active || requests.get(service.name) !== token ||
        targets?.get(service.name) !== targetKey(service) || result.serviceName !== service.name) return false;
    health = {...health, [service.name]: {...result, targetKey: targetKey(service)}};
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
      const nextTargets = new Map(snapshot.map(service => [service.name, targetKey(service)]));
      // Directory polls update metadata independently. Timed and manual runs can
      // recheck the same targets once the previous batch has finished.
      const skipUnchanged = options.onlyIfChanged || (options.coalesce && batch !== null);
      if (skipUnchanged && targets?.size === nextTargets.size &&
          snapshot.every(service => targets?.get(service.name) === nextTargets.get(service.name))) return;
      batch?.abort();
      health = Object.fromEntries(Object.entries(health).filter(([name, result]) =>
        nextTargets.has(name) && result.targetKey === nextTargets.get(name)));
      targets = nextTargets;
      requests.clear();
      const token = new AbortController();
      batch = token;
      const work = snapshot.map(service => {
        const request = Symbol(service.name);
        requests.set(service.name, request);
        return {service, request};
      });
      publish();
      try {
        const observations = await Promise.all(work.map(async item =>
          ({...item, result: await probeServiceHealth(item.service, token.signal)})));
        if (!active || batch !== token) return;
        for (const item of observations) accept(item.service, item.request, item.result);
        cacheHealthMap(health);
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
      if (!active || targets?.get(snapshot.name) !== targetKey(snapshot)) return;
      const request = Symbol(snapshot.name);
      requests.set(snapshot.name, request);
      const result = await probeServiceHealth(snapshot);
      if (accept(snapshot, request, result)) {
        cacheHealthMap(health);
        publish();
      }
    },
    dispose(): void {
      active = false;
      batch?.abort();
      batch = null;
      requests.clear();
    },
  };
}
