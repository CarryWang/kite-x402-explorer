import type { ServiceManifest } from '../types/service.js';
import { generateCurlProbe } from './curl-snippet.js';
import { baseUrlProblem } from './base-url.js';
import { validateServiceManifest, type ValidationResult } from '../services/schema-validator.js';

/** Check the fields used in the generated registry README after schema validation. */
export function validateSubmission(manifest: ServiceManifest): ValidationResult {
  const result = validateServiceManifest(manifest);
  if (!result.valid) return result;
  const message = baseUrlProblem(manifest.base_url ?? '');
  const errors: ValidationResult['errors'] = [];
  if (message) errors.push({ path: '/base_url', message });
  if (!manifest.upstream.name.trim()) {
    errors.push({ path: '/upstream/name', message: 'Enter an upstream name for the registry README.' });
  }
  return { valid: errors.length === 0, errors };
}

/** Escapes text for a single Markdown table cell. */
function cell(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r\n?|\n/g, ' ')
    .replace(/\|/g, '\\|');
}

/** Wraps text in a Markdown inline code span that stays valid when it contains backticks. */
function codeSpan(value: string): string {
  const text = cell(value);
  const fence = text.includes('`') ? '``' : '`';
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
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
      `| ${endpoint.method} | ${codeSpan(endpoint.path)} | ${cell(endpoint.price_usd)} | ${cell(endpoint.summary)} |`),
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
