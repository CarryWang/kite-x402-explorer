import type { ServiceManifest, ServiceEndpoint } from '../types/service.js';
import { snippetContext } from './client-snippets.js';

const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The tool arguments go in the request body for POST/PUT/PATCH endpoints whose
 * example body is a JSON object, and in the query string otherwise.
 */
function argumentShape(endpoint: ServiceEndpoint): { keys: string[]; inBody: boolean } {
  const body = endpoint.example_request?.body;
  if (BODY_METHODS.has(endpoint.method.toUpperCase()) && isPlainObject(body)) {
    return { keys: Object.keys(body), inBody: true };
  }
  return { keys: Object.keys(endpoint.example_request?.query ?? {}), inBody: false };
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
export function agentToolName(service: ServiceManifest, endpoint: ServiceEndpoint): string {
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

/**
 * A self-contained agent tool definition. execute() calls the endpoint and,
 * on HTTP 402, returns the decoded PAYMENT-REQUIRED terms. Like the other
 * generated snippets it never signs or pays.
 */
export function buildAgentToolSnippet(service: ServiceManifest, endpoint: ServiceEndpoint): string {
  const { fullUrl, queryParams, tokenSymbol } = snippetContext(service, endpoint);
  const { keys, inBody } = argumentShape(endpoint);
  const method = endpoint.method.toUpperCase();
  // 清单示例只补充请求元数据，不能携带任何预置付款授权发出探测。
  const headers = Object.entries(endpoint.example_request?.headers ?? {}).filter(
    ([name]) => !['payment-signature', 'x-payment'].includes(name.toLowerCase()),
  );
  // 自定义媒体类型按大小写不敏感保留，仅对象请求体缺省时补JSON类型。
  if (inBody && !headers.some(([name]) => name.toLowerCase() === 'content-type')) {
    headers.push(['Content-Type', 'application/json']);
  }
  const headerInit = headers.length ? `\n    headers: ${JSON.stringify(headers)},` : '';
  const properties = keys.length
    ? `{\n${keys.map((k) => `      ${JSON.stringify(k)}: { type: "string" },`).join('\n')}\n    }`
    : '{}';
  const request = inBody
    ? `  const res = await fetch(${JSON.stringify(fullUrl + queryParams)}, {
    method: "${method}",${headerInit}
    body: JSON.stringify(args),
    redirect: "error",
  });`
    : `  const url = new URL(${JSON.stringify(fullUrl)});
  for (const [key, value] of Object.entries(args)) url.searchParams.set(key, String(value));
  const res = await fetch(url, {
    method: "${method}",${headerInit}
    redirect: "error",
  });`;

  return `// Agent tool definition (OpenAI / LangChain function-calling shape).
// execute() does not sign or pay. On HTTP 402 it returns the decoded x402 terms;
// approve them in your own wallet code, then retry with a PAYMENT-SIGNATURE header.
// 清单中的 PAYMENT-SIGNATURE / X-PAYMENT 示例不会被复制到未付款请求。
function decodePaymentRequired(header: string): unknown {
  const bytes = Uint8Array.from(atob(header.trim()), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

export const ${agentToolExportName(agentToolName(service, endpoint))} = {
  name: ${JSON.stringify(agentToolName(service, endpoint))},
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
