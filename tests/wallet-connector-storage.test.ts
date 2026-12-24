import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { WalletConnector } from '../src/components/playground/WalletConnector.js';
import { privateKeyToAccount } from 'viem/accounts';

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

test('sandbox wallet replaces malformed or out-of-range stored keys instead of crashing', () => {
  for (const stored of ['0x', '0xfixture-only', '0x' + 'f'.repeat(64)]) {
    const writes: string[] = [];
    replaceStorage({
      getItem() { return stored; },
      setItem(_key: string, value: string) { writes.push(value); },
    });
    const html = renderConnector();
    assert.match(html, /SANDBOX AGENT ADDRESS/);
    assert.match(html, /0x[0-9a-fA-F]{40}/);
    assert.equal(writes.length, 1);
    assert.match(writes[0], /^0x[0-9a-fA-F]{64}$/);
  }
});

test('sandbox wallet keeps a valid stored key', () => {
  const key = ('0x' + '11'.repeat(32)) as `0x${string}`;
  const expected = privateKeyToAccount(key).address;
  let writes = 0;
  replaceStorage({
    getItem() { return key; },
    setItem() { writes++; },
  });
  const html = renderConnector();
  assert.ok(html.includes(expected));
  assert.equal(writes, 0);
});
