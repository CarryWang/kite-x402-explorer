import type { ServiceManifest } from '../types/service.js';

/** Escapes text for a single Markdown table cell. */
function cell(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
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
      `curl -i "${manifest.base_url}${manifest.endpoints[0].path}"`,
      '# 402 with a PAYMENT-REQUIRED header until a payment is attached',
      '```',
    );
  }
  return lines.join('\n') + '\n';
}
