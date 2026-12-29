import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DEFAULT_DIRECTORY_QUERY } from '../src/lib/directory-query.js';
import { DirectoryView } from '../src/components/directory/DirectoryView.tsx';
import { INITIAL_SERVICES } from '../src/services/sample-services.ts';
import { validateServiceManifest } from '../src/services/schema-validator.ts';
import type { ServiceManifest } from '../src/types/service.ts';
import type { ServiceHealthStatus } from '../src/types/health.ts';

const sample = INITIAL_SERVICES[0]!;
const named = (name: string): ServiceManifest => ({ ...sample, name });
const observed = (name: string): ServiceHealthStatus => ({
  serviceName: name, status: 'healthy', latencyMs: 12, httpStatus: 200,
  networkMatched: true, assetMatched: true, facilitatorReachable: true,
  lastCheckedAt: '2026-12-01T00:00:00.000Z', endpointChecked: '/healthz',
});

function render(services: ServiceManifest[], healthMap: Record<string, ServiceHealthStatus>): string {
  // 直接渲染真实组件；不替换卡片或状态徽章，也不发起服务/付款请求。
  return renderToStaticMarkup(createElement(DirectoryView, {
    services, healthMap, isProbing: false, onRunBatchProbe: async () => {},
    autoRefreshInterval: 0, onChangeAutoRefresh: () => {}, query: DEFAULT_DIRECTORY_QUERY, onQueryChange: () => {},
    onSelectService: () => {}, onOpenPlayground: () => {},
  }));
}

test('directory renders a schema-valid constructor service before any probe', () => {
  const service = named('constructor');
  assert.equal(validateServiceManifest(service).valid, true);
  const html = render([service], {});
  assert.match(html, /Unchecked/);
  assert.match(html, /0 Healthy/);
});

test('directory excludes inherited health from both cards and summary evidence', () => {
  const healthMap = Object.create({ [sample.name]: observed(sample.name) });
  const html = render([sample], healthMap);
  assert.match(html, /Unchecked/);
  assert.match(html, /0 Healthy/);
  assert.doesNotMatch(html, /title="Healthy \(/);
  assert.match(html, /Avg Latency:[\s\S]*?--<\/strong>/);
});

test('directory retains an own constructor observation including nonenumerable records', () => {
  const healthMap: Record<string, ServiceHealthStatus> = {};
  // 自有记录是否可枚举不改变其业务身份，不能用只复制可枚举字段的修复丢失它。
  Object.defineProperty(healthMap, 'constructor', { value: observed('constructor') });
  const html = render([named('constructor')], healthMap);
  assert.match(html, /title="Healthy \(12ms\)/);
  assert.match(html, /1 Healthy/);
  assert.doesNotMatch(html, /Unchecked/);
});

test('directory keeps ordinary own observations and missing services independent', () => {
  const html = render([sample, named('another-service')], { [sample.name]: observed(sample.name) });
  assert.equal((html.match(/title="Healthy \(12ms\)/g) ?? []).length, 1);
  assert.equal((html.match(/>Unchecked<\/span>/g) ?? []).length, 1);
  assert.match(html, /1 Healthy/);
});
