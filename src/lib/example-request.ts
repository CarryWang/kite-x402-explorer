import type { ServiceEndpoint, ServiceStatus } from '../types/service.js';

export type ExampleRequest = NonNullable<ServiceEndpoint['example_request']>;

export type ExampleRequestParse =
  | { ok: true; value: ExampleRequest | undefined }
  | { ok: false; error: string };

const ALLOWED_KEYS = ['query', 'headers', 'body'];

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isStringRecord = (value: unknown): value is Record<string, string> =>
  isPlainObject(value) && Object.values(value).every((entry) => typeof entry === 'string');

/** The registry CI requires an example_request on every endpoint once a service is not a draft. */
export const exampleRequestRequired = (status: ServiceStatus) => status !== 'draft';

/** JSON text shown in the builder for an endpoint's example_request ('' when there is none). */
export function formatExampleRequest(value: ExampleRequest | undefined): string {
  return value === undefined ? '' : JSON.stringify(value, null, 2);
}

/**
 * Parses the builder's example_request text. Empty text removes the field.
 * Otherwise it must be a JSON object with only `query`, `headers` and `body`,
 * where `query` and `headers` are objects mapping names to string values, as
 * required by the manifest types and the generated request snippets.
 */
export function parseExampleRequestInput(text: string): ExampleRequestParse {
  if (text.trim() === '') return { ok: true, value: undefined };
  let parsed: unknown;
  try {
    let overflow = false;
    parsed = JSON.parse(text, (_, value) => {
      if (typeof value === 'number' && !Number.isFinite(value)) overflow = true;
      return value;
    });
    if (overflow) return { ok: false, error: 'Numbers must be finite' };
  } catch {
    return { ok: false, error: 'Not valid JSON' };
  }
  if (!isPlainObject(parsed)) return { ok: false, error: 'Must be a JSON object such as {"query": {"q": "kite"}}' };
  const unknown = Object.keys(parsed).filter((key) => !ALLOWED_KEYS.includes(key));
  if (unknown.length > 0) return { ok: false, error: `Only query, headers and body are allowed (found ${unknown.join(', ')})` };
  for (const key of ['query', 'headers'] as const) {
    if (key in parsed && !isPlainObject(parsed[key])) return { ok: false, error: `${key} must be an object` };
    if (key in parsed && !isStringRecord(parsed[key])) return { ok: false, error: `${key} values must be strings` };
  }
  return { ok: true, value: parsed as ExampleRequest };
}
