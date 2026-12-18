import type { ServiceManifest, ServiceStatus } from '../types/service.js';

// URL parsing alone normalizes empty delimiters and backslashes.
const BASE_URL_PATTERN = /^https:\/\/[^/\\\s?#@]+$/;

/** The registry schema requires base_url for testnet and live services. */
export function baseUrlRequired(status: ServiceStatus): boolean {
  return status !== 'draft';
}

/** Returns why the text is not a valid base_url, or null when it is valid or empty. */
export function baseUrlProblem(text: string): string | null {
  if (text === '' || (BASE_URL_PATTERN.test(text) && URL.canParse(text))) return null;
  return 'Use the https origin only, such as https://api.example.com (no credentials, path, trailing slash, query or fragment)';
}

/** Sets base_url from the field text; an empty field removes the key instead of writing "". */
export function withBaseUrl(manifest: ServiceManifest, text: string): ServiceManifest {
  const { base_url: _previous, ...rest } = manifest;
  return text === '' ? rest : { ...rest, base_url: text };
}
