import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { buildAgentToolSnippet } from '../src/lib/agent-tool-snippet.js';
import { INITIAL_SERVICES } from '../src/services/sample-services.js';
import type { ServiceEndpoint, ServiceManifest } from '../src/types/service.js';

const service = (overrides: Partial<ServiceManifest> = {}): ServiceManifest => ({
  schema: 1,
  name: 'demo-service',
  display_name: 'Demo Service',
  description: 'A demo service used by the snippet tests.',
  maintainer: { github: 'demo' },
  status: 'testnet',
  base_url: 'https://demo.sandbox.gokite.ai',
  network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'demo', url: 'https://example.com' },
  endpoints: [],
  categories: ['other'],
  ...overrides,
});

const endpoint = (overrides: Partial<ServiceEndpoint> = {}): ServiceEndpoint => ({
  method: 'GET',
  path: '/v1/demo',
  summary: 'Demo endpoint for tests',
  price_usd: '0.001',
  ...overrides,
});

interface AgentTool {
  name: string;
  description: string;
  parameters: { type: string; properties: Record<string, unknown> };
  execute: (args: Record<string, string>) => Promise<Record<string, unknown>>;
}

interface Call {
  url: string;
  init: RequestInit;
}

/** Compiles the generated snippet and loads it as a module. Its fetch calls go to `respond`. */
async function loadTool(code: string, respond: () => Response): Promise<{ tool: AgentTool; calls: Call[] }> {
  const diagnostics: string[] = [];
  const js = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  for (const d of js.diagnostics ?? []) diagnostics.push(ts.flattenDiagnosticMessageText(d.messageText, '\n'));
  assert.deepEqual(diagnostics, [], 'snippet is valid TypeScript');

  const calls: Call[] = [];
  globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    return respond();
  }) as typeof fetch;
  const mod = await import(`data:text/javascript;base64,${Buffer.from(js.outputText).toString('base64')}`);
  return { tool: Object.values(mod)[0] as AgentTool, calls };
}

const realFetch = globalThis.fetch;
test.after(() => {
  globalThis.fetch = realFetch;
});

const challenge = {
  x402Version: 2,
  resource: { url: 'https://demo.sandbox.gokite.ai/v1/demo', description: '巴西天气 · São Paulo · �' },
  accepts: [{ scheme: 'exact', network: 'eip155:2368', amount: '1000000000000000', payTo: '0x1111111111111111111111111111111111111111' }],
};
const paymentRequired = () =>
  new Response('{}', {
    status: 402,
    headers: { 'PAYMENT-REQUIRED': Buffer.from(JSON.stringify(challenge), 'utf8').toString('base64') },
  });

test('agent tool rejects invalid UTF-8 inside otherwise parseable challenge JSON', async () => {
  const bytes = Buffer.from(JSON.stringify(challenge));
  bytes[bytes.indexOf(challenge.accepts[0].amount)] = 0xff;
  const raw = bytes.toString('base64');
  const { tool } = await loadTool(buildAgentToolSnippet(service(), endpoint()), () =>
    new Response('', { status: 402, headers: { 'PAYMENT-REQUIRED': raw } }),
  );

  assert.deepEqual(await tool.execute({}), {
    status: 402,
    error: 'PAYMENT-REQUIRED header is not base64 JSON',
    raw,
  });
});

test('agent tool calls only code it defines and returns the decoded 402 terms', async () => {
  const ep = endpoint({ example_request: { query: { city: 'Lisbon' } } });
  const { tool, calls } = await loadTool(buildAgentToolSnippet(service(), ep), paymentRequired);

  assert.equal(tool.name, 'demo_service_get_demo');
  assert.deepEqual(Object.keys(tool.parameters.properties), ['city']);

  const result = await tool.execute({ city: 'São Paulo' });
  assert.deepEqual(result, { status: 402, paymentRequired: challenge });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://demo.sandbox.gokite.ai/v1/demo?city=S%C3%A3o+Paulo');
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].init.redirect, 'error');
});

test('agent tool never signs or pays', () => {
  const code = buildAgentToolSnippet(service(), endpoint());
  assert.doesNotMatch(code, /AutoPayment|signTypedData|privateKey|PRIVATE_KEY/i);
  assert.doesNotMatch(code, /headers:\s*\{[^}]*PAYMENT-SIGNATURE/);
});

test('agent tool sends JSON-object bodies for POST endpoints', async () => {
  const ep = endpoint({ method: 'POST', example_request: { body: { prompt: 'hi', lang: 'en' } } });
  const { tool, calls } = await loadTool(buildAgentToolSnippet(service(), ep), () => new Response('{"ok":true}', { status: 200 }));

  assert.deepEqual(Object.keys(tool.parameters.properties), ['prompt', 'lang']);
  const result = await tool.execute({ prompt: 'hello', lang: 'pt' });
  assert.deepEqual(result, { status: 200, body: '{"ok":true}' });
  assert.equal(calls[0].url, 'https://demo.sandbox.gokite.ai/v1/demo');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.body, JSON.stringify({ prompt: 'hello', lang: 'pt' }));
});

test('agent tool keeps documented query arguments on POST endpoints with JSON-object bodies', async () => {
  const ep = endpoint({
    method: 'POST',
    example_request: { query: { version: '2' }, body: { prompt: 'hi', lang: 'en' } },
  });
  const { tool, calls } = await loadTool(
    buildAgentToolSnippet(service(), ep),
    () => new Response('{"ok":true}', { status: 200 }),
  );

  assert.deepEqual(Object.keys(tool.parameters.properties), ['version', 'prompt', 'lang']);
  await tool.execute({ version: '2', prompt: 'hello', lang: 'pt', extra: 'ignored' });

  assert.equal(calls[0].url, 'https://demo.sandbox.gokite.ai/v1/demo?version=2');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.body, JSON.stringify({ prompt: 'hello', lang: 'pt' }));
});

test('agent tool without example parameters declares none', async () => {
  const { tool, calls } = await loadTool(buildAgentToolSnippet(service(), endpoint()), paymentRequired);
  assert.deepEqual(tool.parameters.properties, {});
  await tool.execute({});
  assert.equal(calls[0].url, 'https://demo.sandbox.gokite.ai/v1/demo');
});

test('agent tool reports a malformed or missing PAYMENT-REQUIRED header instead of throwing', async () => {
  const bad = await loadTool(buildAgentToolSnippet(service(), endpoint()), () =>
    new Response('', { status: 402, headers: { 'PAYMENT-REQUIRED': 'not base64 json' } }),
  );
  assert.equal((await bad.tool.execute({})).error, 'PAYMENT-REQUIRED header is not base64 JSON');

  const missing = await loadTool(buildAgentToolSnippet(service(), endpoint()), () => new Response('', { status: 402 }));
  assert.equal((await missing.tool.execute({})).error, '402 response without a PAYMENT-REQUIRED header');
});

test('every bundled sample endpoint renders a runnable agent tool', async () => {
  for (const svc of INITIAL_SERVICES) {
    for (const ep of svc.endpoints) {
      const code = buildAgentToolSnippet(svc, ep);
      assert.doesNotMatch(code, /undefined|\[object Object\]/, `${svc.name} ${ep.path}`);
      const { tool } = await loadTool(code, paymentRequired);
      const result = await tool.execute({});
      assert.equal(result.status, 402, `${svc.name} ${ep.path}`);
    }
  }
});

// Tool names must match ^[a-zA-Z0-9_-]{1,64}$ in function-calling APIs, and an
// agent's tools are told apart by name and description.
const TOOL_NAME = /^[a-zA-Z0-9_-]{1,64}$/;

test('each endpoint of a service gets its own tool name, export and description', async () => {
  let multi = 0;
  for (const svc of INITIAL_SERVICES) {
    if (svc.endpoints.length > 1) multi++;
    const names = new Set<string>();
    const exports = new Set<string>();
    for (const ep of svc.endpoints) {
      const code = buildAgentToolSnippet(svc, ep);
      const exported = /export const (\w+) =/.exec(code)?.[1];
      assert.ok(exported, `${svc.name} ${ep.path} exports a tool`);
      const { tool } = await loadTool(code, paymentRequired);
      assert.match(tool.name, TOOL_NAME, `${svc.name} ${ep.method} ${ep.path}`);
      assert.ok(!names.has(tool.name), `${svc.name}: two endpoints share the tool name ${tool.name}`);
      assert.ok(!exports.has(exported), `${svc.name}: two endpoints share the export ${exported}`);
      names.add(tool.name);
      exports.add(exported);
      assert.ok(tool.description.includes(ep.summary), `${svc.name} ${ep.path}: the description says what this endpoint does`);
      assert.ok(tool.description.includes(`${ep.method} ${ep.path}`));
    }
  }
  assert.ok(multi > 0, 'the samples include services with several endpoints');
});

test('a tool name too long for function calling is cut to 64 characters and stays distinct', async () => {
  const svc = service({ name: 'a-very-long-service-name-for-an-agent-marketplace-entry' });
  const tools = await Promise.all(['/v1/reports/quarterly/revenue-by-region', '/v1/reports/quarterly/revenue-by-product'].map(async (path) =>
    (await loadTool(buildAgentToolSnippet(svc, endpoint({ path })), paymentRequired)).tool));
  for (const tool of tools) assert.match(tool.name, TOOL_NAME);
  assert.notEqual(tools[0].name, tools[1].name);
});

async function generatedNames(paths: string[]) {
  const svc = service({ endpoints: paths.map((path) => endpoint({ path })) });
  const names: Record<string, string> = {};
  const exports = new Set<string>();
  for (const ep of svc.endpoints) {
    const code = buildAgentToolSnippet(svc, ep);
    const { tool } = await loadTool(code, paymentRequired);
    assert.match(tool.name, TOOL_NAME);
    names[ep.path] = tool.name;
    const identifier = /export const (\w+) =/.exec(code)?.[1];
    assert.ok(identifier);
    exports.add(identifier);
  }
  assert.equal(new Set(Object.values(names)).size, paths.length);
  assert.equal(exports.size, paths.length);
  return names;
}

test('normalized paths and numeric export segments stay distinct in either order', async () => {
  const paths = ['/v1/user-info', '/v1/user/info', '/v1/user_info', '/v1/user1', '/v1/user/1', '/v1/demo'];
  const names = await generatedNames(paths);
  assert.equal(names['/v1/demo'], 'demo_service_get_demo');
  assert.deepEqual(await generatedNames([...paths].reverse()), names);

  // A real endpoint can already own the would-be suffixed name.
  const taken = names[paths[0]];
  const extra = '/v1/' + taken.slice('demo_service_get_'.length);
  assert.equal((await generatedNames([...paths, extra]))[extra], taken);
});

test('long paths that normalize identically remain distinct after truncation', async () => {
  const prefix = '/v1/' + 'reports/'.repeat(8);
  await generatedNames([prefix + 'by-day', prefix + 'by/day']);
});
