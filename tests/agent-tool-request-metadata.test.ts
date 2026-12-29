import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { buildAgentToolSnippet } from '../src/lib/agent-tool-snippet.js';
import type { ServiceEndpoint, ServiceManifest } from '../src/types/service.js';

const service: ServiceManifest = {
  schema: 1, name: 'metadata-demo', display_name: 'Metadata Demo',
  description: 'Offline request metadata fixture', maintainer: { github: 'demo' },
  status: 'testnet', base_url: 'https://metadata.example.invalid',
  network: 'eip155:2368', pay_to: '0x1111111111111111111111111111111111111111',
  upstream: { name: 'demo', url: 'https://example.invalid' },
  endpoints: [], categories: ['other'],
};
const endpoint = (overrides: Partial<ServiceEndpoint>): ServiceEndpoint => ({
  method: 'GET', path: '/v1/demo', summary: 'Offline fixture', price_usd: '0.001', ...overrides,
});
interface Tool {
  parameters: { properties: Record<string, unknown> };
  execute: (args: Record<string, string>) => Promise<Record<string, unknown>>;
}
interface Call { url: string; init: RequestInit }

/** 编译用户实际复制的片段；fetch记录器不调用原网络入口，测试不签名或付款。 */
async function execute(ep: ServiceEndpoint, args: Record<string, string>, response: Response) {
  const snippet = buildAgentToolSnippet(service, ep);
  const compiled = ts.transpileModule(snippet, {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  assert.deepEqual(compiled.diagnostics ?? [], [], 'generated TypeScript parses');
  const calls: Call[] = [];
  const previous = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    return response;
  }) as typeof fetch;
  try {
    const mod = await import(`data:text/javascript;base64,${Buffer.from(compiled.outputText).toString('base64')}`);
    const tool = Object.values(mod)[0] as Tool;
    const result = await tool.execute(args);
    assert.equal(calls.length, 1, 'discovery does not retry a paid request');
    assert.equal(calls[0].init.redirect, 'error');
    return { result, call: calls[0], properties: tool.parameters.properties, snippet };
  } finally {
    globalThis.fetch = previous;
  }
}

test('body-backed agent tools preserve fixed query and documented request headers', async () => {
  const ep = endpoint({ method: 'POST', example_request: {
    query: { locale: 'pt BR', trace: 'demo&only' },
    headers: { 'X-Demo-Request': 'offline-review', 'content-type': 'application/vnd.demo+json' },
    body: { prompt: 'example' },
  } });
  const { result, call, properties } = await execute(ep, { prompt: '你好 & Kite' }, new Response('ok'));
  assert.equal(call.url, 'https://metadata.example.invalid/v1/demo?locale=pt+BR&trace=demo%26only');
  assert.deepEqual(Object.keys(properties), ['prompt']);
  assert.equal(call.init.method, 'POST');
  assert.equal(call.init.body, JSON.stringify({ prompt: '你好 & Kite' }));
  const headers = new Headers(call.init.headers);
  assert.equal(headers.get('X-Demo-Request'), 'offline-review');
  assert.equal(headers.get('Content-Type'), 'application/vnd.demo+json');
  assert.deepEqual([...headers.keys()], ['content-type', 'x-demo-request']);
  assert.deepEqual(result, { status: 200, body: 'ok' });
});

test('query-backed agent tools retain discovery headers and return 402 terms without retry', async () => {
  const ep = endpoint({ example_request: {
    query: { q: 'example' }, headers: { Accept: 'application/vnd.demo+json', 'X-Demo-Locale': 'zh-CN' },
  } });
  const terms = { x402Version: 2, resource: { url: 'https://example.invalid', description: '离线条款' }, accepts: [] };
  const response = new Response('', { status: 402, headers: {
    'PAYMENT-REQUIRED': Buffer.from(JSON.stringify(terms), 'utf8').toString('base64'),
  } });
  const { result, call } = await execute(ep, { q: 'actual & 模型' }, response);
  assert.equal(new Headers(call.init.headers).get('Accept'), 'application/vnd.demo+json');
  assert.equal(new Headers(call.init.headers).get('X-Demo-Locale'), 'zh-CN');
  assert.equal(new Headers(call.init.headers).has('Content-Type'), false);
  assert.equal(call.url, 'https://metadata.example.invalid/v1/demo?q=actual+%26+%E6%A8%A1%E5%9E%8B');
  assert.equal(call.init.body, undefined);
  assert.deepEqual(result, { status: 402, paymentRequired: terms });
});

test('documented payment headers are excluded from the unsigned discovery request', async () => {
  // 这些本地占位字符串不是有效签名，不能把清单示例升级为付款授权。
  const ep = endpoint({ example_request: { headers: {
    'pAyMeNt-SiGnAtUrE': 'local-placeholder', 'X-PaYmEnT': 'local-placeholder', 'X-Demo-Mode': 'offline',
  } } });
  const { call, snippet } = await execute(ep, {}, new Response('ok'));
  const headers = new Headers(call.init.headers);
  assert.equal(headers.get('X-Demo-Mode'), 'offline');
  assert.equal(headers.has('PAYMENT-SIGNATURE'), false);
  assert.equal(headers.has('X-PAYMENT'), false);
  assert.doesNotMatch(snippet, /signTypedData|AutoPayment|privateKey/i);
});

test('ordinary body tools retain JSON default and do not gain an empty query delimiter', async () => {
  const ep = endpoint({ method: 'PATCH', example_request: { body: { prompt: 'example' }, query: {} } });
  const { call } = await execute(ep, { prompt: 'control' }, new Response('control'));
  assert.equal(call.url, 'https://metadata.example.invalid/v1/demo');
  assert.equal(call.init.method, 'PATCH');
  assert.equal(new Headers(call.init.headers).get('Content-Type'), 'application/json');
  assert.equal(call.init.body, '{"prompt":"control"}');
});
