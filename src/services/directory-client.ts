import { REGISTRY_REFRESH_TIMEOUT_MS } from './probe-timeouts.js';
import { validateServiceManifest } from './schema-validator.js';
import type { ServiceManifest } from '../types/service.js';

export interface DirectoryProvenance {
  source: 'demo' | 'official';
  commit: string | null;
  fetchedAt: string | null;
  stale: boolean;
  error: string | null;
  errors: { path: string; error: string }[];
}

export class DirectoryLoadError extends Error {
  constructor(message: string, readonly registry: DirectoryProvenance | null = null) {
    super(message);
  }
}

function normalizeFetchTime(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // Check the calendar day before converting offsets to UTC. Date.parse can roll
  // February 30 into March, while a valid offset can legitimately change the day.
  const day = /^\d{4}-\d{2}-\d{2}(?=$|[Tt ])/u.exec(value)?.[0];
  if (!day) return null;
  const midnight = Date.parse(day);
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function readProvenance(value: unknown): DirectoryProvenance | null {
  if (typeof value !== 'object' || value === null) return null;
  const { source, commit, fetchedAt, stale, error, errors } = value as Record<string, unknown>;
  if (source === 'demo') {
    return {source, commit:null, fetchedAt:null, stale:false, error:null, errors:[]};
  }
  if (source !== 'official') return null;
  const manifestErrors = Array.isArray(errors)
    ? errors.filter((entry): entry is DirectoryProvenance['errors'][number] =>
        typeof entry?.path === 'string' && typeof entry?.error === 'string')
    : [];
  return {
    source,
    commit: typeof commit === 'string' && /^[a-f0-9]{40}$/i.test(commit) ? commit : null,
    fetchedAt: normalizeFetchTime(fetchedAt),
    stale: stale === true,
    error: typeof error === 'string' && error.length > 0 ? error : null,
    errors: manifestErrors,
  };
}

export async function loadDirectory(fetcher: typeof fetch = fetch): Promise<{
  services: ServiceManifest[];
  note: string;
  registry: DirectoryProvenance;
}> {
  const response = await fetcher('/api/services', {signal:AbortSignal.timeout(REGISTRY_REFRESH_TIMEOUT_MS + 3_000), cache:'no-store'});
  if (!response.ok) {
    // A cold official registry failure can still report why no snapshot is available.
    const data = response.status === 503 ? await response.json().catch(() => null) : null;
    const registry = readProvenance(data?.registry);
    throw new DirectoryLoadError(
      'Service directory unavailable (HTTP ' + response.status + ')',
      registry?.source === 'official' ? registry : null,
    );
  }

  const data = await response.json();
  const registry = readProvenance(data?.registry);
  if (!Array.isArray(data?.services) || data.services.some((service: unknown) => !validateServiceManifest(service).valid)) {
    // Keep the source switch, but never advertise an invalid snapshot as loaded.
    const message = 'Service directory returned invalid manifests';
    throw new DirectoryLoadError(message, registry?.source === 'official'
      ? {...registry, commit: null, fetchedAt: null, stale: true, error: message}
      : null);
  }
  if (!registry) throw new DirectoryLoadError('Service directory is missing source metadata');
  const note = registry.source === 'demo'
    ? 'Bundled demo directory; addresses and availability are not verified.'
    : registry.error && registry.stale ? 'Official directory · stale: ' + registry.error : 'Official directory.';
  return {services:data.services, note, registry};
}
