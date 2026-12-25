import type { ServiceManifest } from '../types/service.js';
import { parseAndValidateManifest } from '../services/manifest-loader.js';

/** The registry reader's limit for one manifest. */
export const MAX_MANIFEST_BYTES = 64 * 1024;

export type ReadManifestResult = { ok: true; manifest: ServiceManifest } | { ok: false; problems: string[] };

/** Reads the text of an existing service.yaml for the builder, or says what to fix in it. */
export function readManifestText(raw: string): ReadManifestResult {
  if (new TextEncoder().encode(raw).length > MAX_MANIFEST_BYTES) {
    return { ok: false, problems: [`The text is larger than ${MAX_MANIFEST_BYTES / 1024} KiB, the most the directory reads per manifest.`] };
  }
  // Editors on Windows may save a byte order mark. File.text() drops it, pasted text keeps it.
  const result = parseAndValidateManifest(raw.replace(/^\uFEFF/, ''));
  if (result.success && result.manifest) return { ok: true, manifest: result.manifest };
  const issues = result.validation?.errors ?? [];
  if (issues.length > 0) return { ok: false, problems: issues.map((issue) => `${issue.path}: ${issue.message}`) };
  return { ok: false, problems: [result.error ?? 'The text is not a service manifest.'] };
}
