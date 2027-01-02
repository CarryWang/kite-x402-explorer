import yaml from 'js-yaml';
import type { ServiceManifest } from '../types/service.js';
import { validateServiceManifest, type ValidationResult } from './schema-validator.js';

export interface ParseManifestResult {
  success: boolean;
  manifest?: ServiceManifest;
  validation?: ValidationResult;
  error?: string;
}

// Registry CI and browser consumers serialize the manifest as JSON; a YAML
// anchor referring to its own ancestor cannot round-trip through JSON.
function hasCyclicReference(value: unknown, ancestors = new WeakSet<object>()): boolean {
  if (!value || typeof value !== 'object') return false;
  if (ancestors.has(value)) return true;
  ancestors.add(value);
  const children = Array.isArray(value) ? value : Object.values(value);
  for (const child of children) {
    if (hasCyclicReference(child, ancestors)) return true;
  }
  ancestors.delete(value);
  return false;
}

/**
 * Parses raw YAML or JSON string and validates it against the official schema.
 *
 * The registry CI (scripts/validate.mjs) parses with the `yaml` package's
 * YAML 1.2 core schema. js-yaml's default schema adds two YAML 1.1 extras the
 * CI does not have: `<<` merge keys (the CI keeps `<<` as a plain key, which the
 * schema rejects) and unquoted dates (the CI keeps `2026-12-01` as a string;
 * js-yaml turns it into a Date, so example query values would be sent as
 * `2026-12-01T00:00:00.000Z`). CORE_SCHEMA matches the CI on both.
 */
export function parseAndValidateManifest(rawText: string): ParseManifestResult {
  try {
    const parsed = yaml.load(rawText, { schema: yaml.CORE_SCHEMA });
    if (!parsed || typeof parsed !== 'object') {
      return {
        success: false,
        error: 'YAML did not evaluate to a valid object',
      };
    }
    if (hasCyclicReference(parsed)) {
      return {
        success: false,
        error: 'YAML document must not contain cyclic aliases',
      };
    }

    const validation = validateServiceManifest(parsed);
    if (!validation.valid) {
      return {
        success: false,
        validation,
        error: `Schema validation failed: ${validation.errors.map((e) => `${e.path}: ${e.message}`).join(', ')}`,
      };
    }

    return {
      success: true,
      manifest: parsed as ServiceManifest,
      validation,
    };
  } catch (err) {
    return {
      success: false,
      error: `YAML parse error: ${String(err)}`,
    };
  }
}

/**
 * Converts a ServiceManifest object back to formatted YAML.
 */
export function dumpManifestToYaml(manifest: ServiceManifest): string {
  return yaml.dump(manifest, {
    indent: 2,
    lineWidth: -1,
    noRefs: true,
  });
}
