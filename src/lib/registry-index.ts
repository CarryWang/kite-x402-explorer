import type { ServiceManifest } from '../types/service.js';

// What gokite-ai/kite-x402-services asks of a service PR beyond the manifest:
// CONTRIBUTING.md step 8 ("Add a row to services/README.md and open the PR")
// and .github/PULL_REQUEST_TEMPLATE.md.

/** Escapes text for a single Markdown table cell. */
function cell(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
}

/** The service's row for the table in the registry's services/README.md. */
export function buildServicesIndexRow(manifest: ServiceManifest): string {
  const endpoints = manifest.endpoints.map((endpoint) => `\`${cell(`${endpoint.method} ${endpoint.path}`)}\``).join(', ');
  return `| [${manifest.name}](${manifest.name}) | ${manifest.status} | ${manifest.network} | ${endpoints} | @${cell(manifest.maintainer.github)} |`;
}

/** Quotes a value for a POSIX shell. */
function shellQuote(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`;
}

/**
 * Shell lines that add the service's row after the last table line of
 * services/README.md, unless the service is listed already.
 */
export function addServicesIndexRowScript(manifest: ServiceManifest): string {
  const row = buildServicesIndexRow(manifest);
  // awk -v reads backslash escapes, so the \| of an escaped cell is doubled.
  const awkRow = shellQuote(row.replace(/\\/g, '\\\\'));
  const listed = shellQuote(`| [${manifest.name}](${manifest.name}) |`);
  const index = 'services/README.md';
  return [
    `if [ -f ${index} ] && ! grep -qF ${listed} ${index}; then`,
    `  awk -v row=${awkRow} '{ line[NR] = $0; if ($0 ~ /^\\|/) last = NR } END { for (i = 1; i <= NR; i++) { print line[i]; if (i == last) print row } if (!last) print row }' ${index} > ${index}.new && mv ${index}.new ${index}`,
    `  git add ${index}`,
    'fi',
  ].join('\n');
}

/** The registry's pull request template, with "What" filled in from the manifest. */
export function buildPullRequestBody(manifest: ServiceManifest): string {
  const endpoints = manifest.endpoints.map((endpoint) => `\`${endpoint.method} ${endpoint.path}\` ($${endpoint.price_usd})`).join(', ');
  return [
    '## What',
    '',
    '<!-- Updating a service that is already listed? Say what changed instead. -->',
    `Adds \`${manifest.name}\` (${manifest.status}, \`${manifest.network}\`): ${manifest.description.replace(/\s+/g, ' ').trim()}`,
    '',
    `Endpoints: ${endpoints}. **Upstream**: ${manifest.upstream.name} (${manifest.upstream.url}).`,
    '',
    '## Checklist for a new or changed service',
    '',
    '<!-- Tick each box only after you have done it yourself. -->',
    `- [ ] \`services/${manifest.name}/service.yaml\` validates (\`npm run validate\`)`,
    `- [ ] \`services/${manifest.name}/README.md\` explains what the API does and how to deploy the wrapper`,
    '- [ ] No secrets committed (`.env` is ignored; upstream keys live in your deployment)',
    '- [ ] Every endpoint has an `example_request` that succeeded against the deployed `base_url`',
    '- [ ] I paid for one call end to end with a Kite Passport agent and got a 200 (paste the `kpass agent session execute` output or tx hash below)',
    '',
    '## Evidence',
    '',
    '<!-- kpass output / transaction hash / curl -i showing the 402 challenge -->',
  ].join('\n');
}
