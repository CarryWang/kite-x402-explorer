import { INITIAL_SERVICES } from '../src/services/sample-services.js';
import { KITE_CHAINS } from '../src/types/kite.js';
import type { ProbeResult, ProbeUnavailableReason } from '../src/types/probe.js';
import { FACILITATOR_URL, type ServerConfig } from './config.js';
import type { RegistrySnapshot } from './official-registry.js';
import { requestPublic, validateTarget } from './outbound.js';

const facilitatorEndpoint = FACILITATOR_URL + '/supported';
const MAX_CONCURRENT_PROBES = 4;
let activeProbes = 0;

function parseJsonBody(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString());
  } catch {
    return null;
  }
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export async function probeRegisteredService(
  serviceName: string,
  config: ServerConfig,
  loadOfficialSnapshot: () => Promise<RegistrySnapshot>,
  request = requestPublic,
): Promise<{status: number; result: ProbeResult}> {
  const unavailable = (status: number, reason: ProbeUnavailableReason) => ({
    status,
    result: {
      kind:'unavailable' as const, source:'none' as const, serviceName,
      checkedAt:new Date().toISOString(), reason,
    },
  });

  const official = config.registrySource === 'official';
  const allowedOrigins = official ? config.officialProbeAllowedOrigins : config.allowedOrigins;
  if (official && allowedOrigins.length === 0) return unavailable(503, 'official_disabled');
  if (activeProbes >= MAX_CONCURRENT_PROBES) return unavailable(503, 'probe_busy');

  activeProbes++;
  try {
    let services = INITIAL_SERVICES;
    if (official) {
      const snapshot = await loadOfficialSnapshot();
      if (!snapshot.registry.commit || snapshot.registry.stale) return unavailable(503, 'registry_unavailable');
      services = snapshot.services;
    }

    const service = services.find(entry => entry.name === serviceName);
    if (!service?.base_url) return unavailable(404, 'target_missing');
    const endpoint = new URL('/healthz', service.base_url).href;
    if (official) {
      try {
        // Verify both origins before starting either outbound request.
        validateTarget(endpoint, allowedOrigins);
        validateTarget(facilitatorEndpoint, allowedOrigins);
      } catch {
        return unavailable(403, 'origin_not_approved');
      }
    }

    const options = {allowedOrigins, method:'GET'};
    // Keep the slot until the sibling request finishes, even if one request fails early.
    const [healthRequest, facilitatorRequest] = await Promise.allSettled(
      [endpoint, facilitatorEndpoint].map(async url => request(url, options)),
    );
    if (healthRequest.status === 'rejected') {
      return unavailable(502, 'upstream_error');
    }
    const health = healthRequest.value;
    const supported = facilitatorRequest.status === 'fulfilled' ? facilitatorRequest.value : null;
    const data = parseJsonBody(health.body);
    const capabilities = supported ? parseJsonBody(supported.body) : null;
    const healthData = isJsonObject(data) ? data : null;
    // An invalid 2xx health payload is not evidence of a live service; keep it unavailable.
    if (!healthData && health.status >= 200 && health.status < 300) {
      return unavailable(502, 'upstream_error');
    }
    const expectedAsset = KITE_CHAINS[service.network].assetAddress;
    const network = typeof healthData?.network === 'string' ? healthData.network : null;
    const asset = typeof healthData?.asset === 'string' ? healthData.asset : null;
    const networkMatched = healthData?.network === service.network;
    const assetMatched = asset !== null && asset.toLowerCase() === expectedAsset.toLowerCase();
    // A reachable upstream with a malformed or unreachable facilitator response is still observed,
    // with facilitatorReachable false, instead of turning the whole probe unavailable.
    const kinds = isJsonObject(capabilities) && Array.isArray(capabilities.kinds) ? capabilities.kinds : [];
    const facilitatorReachable = supported?.status === 200 && kinds.some(
      (kind: unknown) => isJsonObject(kind) &&
        kind.network === service.network && kind.scheme === 'exact' && kind.x402Version === 2);
    return {
      status: health.status >= 200 && health.status < 300 ? 200 : 502,
      result: {
        kind:'observed', source:'live', serviceName, checkedAt:new Date().toISOString(), endpoint,
        httpStatus:health.status,
        network, asset, networkMatched, assetMatched, facilitatorReachable,
      },
    };
  } catch {
    return unavailable(502, 'upstream_error');
  } finally {
    activeProbes--;
  }
}
