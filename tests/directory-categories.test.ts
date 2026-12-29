import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import { DEFAULT_DIRECTORY_QUERY } from '../src/lib/directory-query.js';
import {DirectoryView} from '../src/components/directory/DirectoryView.js';
import {SERVICE_SCHEMA} from '../src/services/schema-validator.js';
import type {ServiceCategory} from '../src/types/service.js';

function categoryLabels(): string[] {
  const html = renderToStaticMarkup(React.createElement(DirectoryView, {
    services: [], healthMap: {}, isProbing: false,
    onRunBatchProbe: async () => {}, autoRefreshInterval: 0,
    onChangeAutoRefresh: () => {}, query: DEFAULT_DIRECTORY_QUERY, onQueryChange: () => {},
    onSelectService: () => {}, onOpenPlayground: () => {},
  }));
  // 读取页面的分类按钮行；不读取组件内部常量，也不把其他筛选按钮混入。
  const row = html.match(/>CATEGORY:<\/span>([\s\S]*?)<\/div>/)?.[1];
  assert.ok(row, 'Actual category button row must render');
  return [...row.matchAll(/<button\b[^>]*>([^<]+)<\/button>/g)]
    .map((match) => match[1].replaceAll('&amp;', '&'));
}

test('directory category buttons cover every manifest schema category exactly once', () => {
  const names: Record<ServiceCategory, string> = {
    ai: 'AI & ML', data: 'Datasets', finance: 'DeFi & Security',
    geo: 'Geography', media: 'Media', messaging: 'Messaging',
    search: 'Search & Scrape', shopping: 'Shopping', weather: 'Weather',
    web: 'Web Services', other: 'Other',
  };
  const expected = ['All Categories', ...SERVICE_SCHEMA.properties.categories.items.enum
    .map((category) => names[category as ServiceCategory])];
  assert.deepEqual(categoryLabels().sort(), expected.sort());
});

test('weather and geography have distinct and accurate category buttons', () => {
  const labels = categoryLabels();
  // 天气筛选不匹配geo，不能以合并标签暗示能检索地理服务。
  assert.ok(labels.includes('Weather'));
  assert.ok(labels.includes('Geography'));
  assert.ok(!labels.includes('Weather & Geo'));
});
