import type { ServiceManifest, ServiceEndpoint } from '../types/service.js';
import { snippetContext } from './client-snippets.js';

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The tool arguments go in the request body for POST/PUT/PATCH endpoints whose
 * example body is a JSON object; documented query arguments are kept in the URL
 * both for those endpoints and for all other methods.
 */
function argumentShape(endpoint: ServiceEndpoint): {
  keys: string[];
  queryKeys: string[];
  bodyKeys: string[];
  inBody: boolean;
} {
  const body = endpoint.example_request?.body;
  const inBody = BODY_METHODS.has(endpoint.method.toUpperCase()) && isPlainObject(body);
  const queryKeys = Object.keys(endpoint.example_request?.query ?? {});
  const bodyKeys = inBody ? Object.keys(body) : [];
  return { keys: [...new Set([...queryKeys, ...bodyKeys])], queryKeys, bodyKeys, inBody };
}

/** Function-calling tool names must match ^[a-zA-Z0-9_-]{1,64}$. */
const TOOL_NAME_MAX = 64;

/** Short stable hash, so names cut to TOOL_NAME_MAX stay distinct. */
function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

/**
 * One tool per endpoint, so the name carries the method and path: an agent
 * given two endpoints of one service gets two distinct tools.
 * e.g. open-meteo-weather + GET /v1/elevation -> open_meteo_weather_get_elevation
 */
function baseToolName(service: ServiceManifest, endpoint: ServiceEndpoint): string {
  const path = endpoint.path.replace(/^\/v1\/?/, '');
  const name = [service.name, endpoint.method, path]
    .join('_')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return name.length <= TOOL_NAME_MAX ? name : `${name.slice(0, TOOL_NAME_MAX - 9).replace(/_+$/, '')}_${shortHash(name)}`;
}

/** The exported constant for a tool: open_meteo_weather_get_elevation -> kiteOpenMeteoWeatherGetElevationTool. */
function agentToolExportName(toolName: string): string {
  return `kite${toolName.split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('')}Tool`;
}

/** Reserve ordinary exports first: even distinct names like user1 and user_1 export as User1. */
export function agentToolName(service: ServiceManifest, endpoint: ServiceEndpoint): string {
  const base = baseToolName(service, endpoint);
  const target = agentToolExportName(base);
  const used = new Set<string>();
  const routes = new Set<string>();
  const route = `${endpoint.method} ${endpoint.path}`;
  for (const other of service.endpoints) {
    const identifier = agentToolExportName(baseToolName(service, other));
    used.add(identifier);
    if (identifier === target) routes.add(`${other.method} ${other.path}`);
  }
  routes.delete(route);
  if (!routes.size) return base;

  // A normalized name can also be an existing endpoint's natural name.
  const prefix = base.slice(0, TOOL_NAME_MAX - 9).replace(/_+$/, '');
  let name = `${prefix}_${shortHash(route)}`;
  for (let i = 1; used.has(agentToolExportName(name)); i++) {
    name = `${prefix}_${shortHash(route + ':' + i)}`;
  }
  return name;
}

/**
 * A self-contained agent tool definition. execute() calls the endpoint and,
 * on HTTP 402, returns the decoded PAYMENT-REQUIRED terms. Like the other
 * generated snippets it never signs or pays.
 */
export function buildAgentToolSnippet(service: ServiceManifest, endpoint: ServiceEndpoint): string {
  const toolName = agentToolName(service, endpoint);
  const { fullUrl, tokenSymbol } = snippetContext(service, endpoint);
  const { keys, queryKeys, bodyKeys, inBody } = argumentShape(endpoint);
  const method = endpoint.method.toUpperCase();
  const properties = keys.length
    ? `{\n${keys.map((k) => `      ${JSON.stringify(k)}: { type: "string" },`).join('\n')}\n    }`
    : '{}';
  const urlSetup = inBody && queryKeys.length
    ? `  const url = new URL(${JSON.stringify(fullUrl)});
  for (const key of ${JSON.stringify(queryKeys)}) {
    const value = args[key];
    if (typeof value === "string") url.searchParams.set(key, value);
  }`
    : `  const url = ${JSON.stringify(fullUrl)};`;
  const bodySetup = `  const bodyArgs: Record<string, string> = {};
  for (const key of ${JSON.stringify(bodyKeys)}) {
    const value = args[key];
    if (typeof value === "string") bodyArgs[key] = value;
  }`;
  const request = inBody
    ? `${urlSetup}
${bodySetup}
  const res = await fetch(url, {
    method: "${method}",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(bodyArgs),
    redirect: "error",
  });`
    : `  const url = new URL(${JSON.stringify(fullUrl)});
  for (const [key, value] of Object.entries(args)) url.searchParams.set(key, String(value));
  const res = await fetch(url, { method: "${method}", redirect: "error" });`;

  return `// Agent tool definition (OpenAI / LangChain function-calling shape).
// execute() does not sign or pay. On HTTP 402 it returns the decoded x402 terms;
// approve them in your own wallet code, then retry with a PAYMENT-SIGNATURE header.
function decodePaymentRequired(header: string): unknown {
  const bytes = Uint8Array.from(atob(header.trim()), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

export const ${agentToolExportName(toolName)} = {
  name: ${JSON.stringify(toolName)},
  description: ${JSON.stringify(`${endpoint.summary} (${method} ${endpoint.path} on ${service.display_name}: ${service.description}) Listed price: $${endpoint.price_usd} (${tokenSymbol}).`)},
  parameters: {
    type: "object",
    properties: ${properties},
    additionalProperties: false,
  },
  execute: async (args: Record<string, string>) => {
${request.replace(/^/gm, '  ')}
    if (res.status === 402) {
      const header = res.headers.get("PAYMENT-REQUIRED");
      if (!header) return { status: 402, error: "402 response without a PAYMENT-REQUIRED header" };
      try {
        return { status: 402, paymentRequired: decodePaymentRequired(header) };
      } catch {
        return { status: 402, error: "PAYMENT-REQUIRED header is not base64 JSON", raw: header };
      }
    }
    return { status: res.status, body: await res.text() };
  },
};`;
}
