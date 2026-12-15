import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ServiceDetailModal} from '../src/components/directory/ServiceDetailModal.js';
import {INITIAL_SERVICES} from '../src/services/sample-services.js';

const props = {service: INITIAL_SERVICES[0], onClose: () => {}, onOpenPlayground: () => {}};

test('closed service details render no focusable overlay', () => {
  assert.equal(renderToStaticMarkup(React.createElement(ServiceDetailModal, {...props, service: null})), '');
});

test('service details expose a named native dialog and a named close button', () => {
  // 不依赖图标或固定ID：辅助技术必须能从当前服务标题识别弹窗。
  const html = renderToStaticMarkup(React.createElement(ServiceDetailModal, props));
  const dialog = html.match(/<dialog\b[^>]*>/)?.[0];
  assert.ok(dialog, 'Details must use the native modal focus boundary');
  assert.match(dialog, /aria-modal="true"/);
  const titleId = dialog.match(/aria-labelledby="([^"]+)"/)?.[1];
  assert.ok(titleId, 'Dialog needs a service-specific accessible name');
  assert.ok(html.includes(`<h2 id="${titleId}"`));
  assert.match(html, /<h2[^>]*>Open-Meteo Weather Forecast<\/h2>/);
  assert.match(html, /<button[^>]*type="button"[^>]*aria-label="Close service details"/);
  // 静态HTML不能提前打开；挂载后由浏览器showModal管理inert和焦点。
  assert.doesNotMatch(dialog, /\sopen(?:[\s=>])/);
});
