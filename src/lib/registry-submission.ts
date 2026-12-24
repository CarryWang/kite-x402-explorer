import type { ServiceManifest } from '../types/service.js';
import { generateCurlProbe } from './curl-snippet.js';
import { baseUrlProblem } from './base-url.js';
import { validateServiceManifest, type ValidationResult } from '../services/schema-validator.js';

/** A query or fragment would consume the endpoint path appended by Explorer. */
export function validateSubmission(manifest: ServiceManifest): ValidationResult {
  const result = validateServiceManifest(manifest);
  if (!result.valid) return result;
  const message = baseUrlProblem(manifest.base_url ?? '');
  return message ? { valid: false, errors: [{ path: '/base_url', message }] } : result;
}

/** Escapes text for a single Markdown table cell. */
function cell(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
}

/**
 * Starter README for services/<name>/README.md.
 *
 * The official registry's CI (scripts/validate.mjs) rejects a service directory
 * without a README.md, so a submission needs this file next to service.yaml.
 */
export function buildServiceReadme(manifest: ServiceManifest): string {
  const network = manifest.network === 'eip155:2368'
    ? 'Kite testnet (`eip155:2368`), paid in pieUSD'
    : 'Kite mainnet (`eip155:2366`), paid in USDC.e';
  const lines = [
    `# ${manifest.display_name || manifest.name}`,
    '',
    manifest.description,
    '',
    '| | |',
    '|---|---|',
    `| Network | ${network} |`,
    `| Pay to | \`${manifest.pay_to}\` |`,
    `| Upstream | ${cell(manifest.upstream.name)} (${cell(manifest.upstream.url)}) |`,
    '',
    '## Endpoints',
    '',
    '| Method | Path | Price (USD) | Summary |',
    '|---|---|---|---|',
    ...manifest.endpoints.map((endpoint) =>
      `| ${endpoint.method} | \`${cell(endpoint.path)}\` | ${cell(endpoint.price_usd)} | ${cell(endpoint.summary)} |`),
  ];
  if (manifest.base_url && manifest.endpoints.length > 0) {
    lines.push(
      '',
      '## Try it',
      '',
      '```bash',
      generateCurlProbe(manifest, manifest.endpoints[0]),
      '# 402 with a PAYMENT-REQUIRED header until a payment is attached',
      '```',
    );
  }
  return lines.join('\n') + '\n';
}
