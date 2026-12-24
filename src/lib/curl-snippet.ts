import type { ServiceManifest, ServiceEndpoint } from '../types/service.js';
import { exampleRequest } from './client-snippets.js';

function quoteShellArgument(value: string): string {
  return "'" + value.replace(/'/g, "'\"'\"'") + "'";
}

/** Generate literal arguments for Bash and other POSIX-compatible shells. */
function curlArguments(service: ServiceManifest, endpoint: ServiceEndpoint) {
  const query = new URLSearchParams(endpoint.example_request?.query).toString();
  const url = `${service.base_url || 'https://your-host'}${endpoint.path}` + (query ? '?' + query : '');
  const { headers, body } = exampleRequest(endpoint);
  const requestFlags = [
    // curl removes "Name:" but sends an empty field for "Name;".
    ...headers.map(([k, v]) => ` \\\n  -H ${quoteShellArgument(v === '' ? `${k};` : `${k}: ${v}`)}`),
    ...(body !== undefined ? [` \\\n  -d ${quoteShellArgument(body)}`] : []),
  ].join('');
  const defaultAccept = headers.some(([name]) => name.toLowerCase() === 'accept')
    ? ''
    : ` \\
  -H "Accept: application/json"`;
  const command = `curl --globoff -i -X ${quoteShellArgument(endpoint.method)} ${quoteShellArgument(url)}${defaultAccept}`;
  const probe = command + requestFlags;
  return { command, requestFlags, probe };
}

export function generateCurlProbe(service: ServiceManifest, endpoint: ServiceEndpoint): string {
  return curlArguments(service, endpoint).probe;
}

export function generateCurlSnippet(service: ServiceManifest, endpoint: ServiceEndpoint): string {
  const { command, requestFlags, probe } = curlArguments(service, endpoint);
  return `# 1. Step 1: Probe endpoint to trigger 402 Challenge
${probe}

# 2. Step 2: Sign EIP-3009 Authorization and send with PAYMENT-SIGNATURE
${command} \\
  -H "PAYMENT-SIGNATURE: <base64-encoded-eip3009-authorization>"${requestFlags}`;
}
