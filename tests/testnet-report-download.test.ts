import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { downloadTestnetReport } from '../src/components/e2e/TestnetE2ESuite.tsx';

test('testnet report download keeps the object URL alive until after the click', async (t: TestContext) => {
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  const previousRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  const events: string[] = [];
  const anchor = {
    href: '',
    download: '',
    click: () => events.push('click'),
    remove: () => events.push('remove'),
  };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: () => anchor,
      body: {
        appendChild: (node: unknown) => {
          assert.equal(node, anchor);
          events.push('append');
        },
        removeChild: (node: unknown) => {
          assert.equal(node, anchor);
          events.push('remove');
        },
      },
    },
  });
  const revoked: string[] = [];
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: () => 'blob:test-report',
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: (url: string) => { revoked.push(url); },
  });
  t.after(() => {
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else Reflect.deleteProperty(globalThis, 'document');
    if (previousCreate) Object.defineProperty(URL, 'createObjectURL', previousCreate);
    if (previousRevoke) Object.defineProperty(URL, 'revokeObjectURL', previousRevoke);
  });

  downloadTestnetReport({ settlementVerified: false });

  assert.equal(anchor.href, 'blob:test-report');
  assert.match(anchor.download, /^kite-testnet-e2e-report-\d{4}-\d{2}-\d{2}\.json$/);
  assert.deepEqual(events, ['append', 'click', 'remove']);
  assert.deepEqual(revoked, [], 'revoking before the deferred download starts can cancel it');
  await new Promise<void>((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(revoked, ['blob:test-report']);
});
