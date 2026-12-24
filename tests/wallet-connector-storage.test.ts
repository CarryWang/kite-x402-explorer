import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WalletConnector } from '../src/components/playground/WalletConnector.js';

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage');

function replaceStorage(value: unknown): void {
  Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value });
}

function renderConnector(): string {
  return renderToStaticMarkup(React.createElement(WalletConnector, {
    targetNetwork: 'eip155:2368',
    onSignerReady: () => {},
  }));
}

afterEach(() => {
  if (originalStorage) Object.defineProperty(globalThis, 'sessionStorage', originalStorage);
  else Reflect.deleteProperty(globalThis, 'sessionStorage');
});

test('sandbox wallet renders when session storage is unavailable', () => {
  replaceStorage(undefined);
  const html = renderConnector();
  assert.match(html, /SANDBOX AGENT ADDRESS/);
  assert.match(html, /0x[0-9a-fA-F]{40}/);
});

test('sandbox wallet renders when session storage access is denied or full', () => {
  replaceStorage({
    getItem() { throw new DOMException('Access denied', 'SecurityError'); },
    setItem() { throw new DOMException('Quota exceeded', 'QuotaExceededError'); },
  });
  const html = renderConnector();
  assert.match(html, /SANDBOX AGENT ADDRESS/);
  assert.match(html, /0x[0-9a-fA-F]{40}/);
});
