import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { SearchShortcutListener } from '../src/components/navigation/SearchShortcutListener.js';

type KeydownListener = (event: KeyboardEvent) => void;

test('search shortcut ignores held keys, IME composition, AltGr-style input and handled events', async () => {
  const listeners = new Set<KeydownListener>();
  const fakeWindow = {
    addEventListener(type: string, listener: KeydownListener) {
      if (type === 'keydown') listeners.add(listener);
    },
    removeEventListener(type: string, listener: KeydownListener) {
      if (type === 'keydown') listeners.delete(listener);
    },
  };
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: fakeWindow });

  let triggers = 0;
  let renderer: TestRenderer.ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(SearchShortcutListener, { onTrigger: () => { triggers += 1; } }));
    });
    assert.equal(listeners.size, 1);

    const fire = (overrides: Partial<KeyboardEvent> = {}) => {
      let prevented = false;
      const event = {
        key: 'k', metaKey: false, ctrlKey: false, altKey: false,
        repeat: false, isComposing: false, defaultPrevented: false,
        preventDefault() { prevented = true; },
        ...overrides,
      } as KeyboardEvent;
      for (const listener of listeners) listener(event);
      return prevented;
    };

    assert.equal(fire({ repeat: true, metaKey: true }), false);
    assert.equal(fire({ isComposing: true, metaKey: true }), false);
    assert.equal(fire({ altKey: true, ctrlKey: true }), false);
    assert.equal(fire({ defaultPrevented: true, metaKey: true }), false);
    assert.equal(fire({ key: 'j', metaKey: true }), false);
    assert.equal(fire({ key: 'k' }), false);
    assert.equal(triggers, 0);

    assert.equal(fire({ metaKey: true }), true);
    assert.equal(fire({ ctrlKey: true, key: 'K' }), true);
    assert.equal(triggers, 2);

    await act(async () => {
      renderer!.unmount();
    });
    assert.equal(listeners.size, 0);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else delete (globalThis as { window?: unknown }).window;
  }
});
