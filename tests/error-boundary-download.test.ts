import assert from 'node:assert/strict';
import test from 'node:test';
import { downloadDiagnosticReport } from '../src/components/common/ExplorerErrorBoundary.js';

test('diagnostic report download attaches the anchor and defers object URL cleanup', async (t) => {
  const events: string[] = [];
  const anchor = {
    href: '',
    download: '',
    click() { events.push('click'); },
    remove() { events.push('remove'); },
  };
  let createdBlob: Blob | undefined;
  const createObjectURL = t.mock.method(URL, 'createObjectURL', (blob: Blob) => {
    createdBlob = blob;
    events.push('create');
    return 'blob:diagnostic-report';
  });
  const revokeObjectURL = t.mock.method(URL, 'revokeObjectURL', (url: string) => {
    events.push('revoke:' + url);
  });
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: (tag: string) => {
        assert.equal(tag, 'a');
        events.push('createElement');
        return anchor;
      },
      body: {
        appendChild: (element: unknown) => {
          assert.equal(element, anchor);
          events.push('append');
        },
      },
    },
  });
  t.after(() => {
    if (documentDescriptor) Object.defineProperty(globalThis, 'document', documentDescriptor);
    else Reflect.deleteProperty(globalThis, 'document');
  });

  downloadDiagnosticReport({ errorMessage: 'boom' });

  assert.equal(anchor.href, 'blob:diagnostic-report');
  assert.match(anchor.download, /^kite-explorer-error-\d+\.json$/);
  assert.deepEqual(events, ['create', 'createElement', 'append', 'click', 'remove']);
  assert.equal(revokeObjectURL.mock.callCount(), 0, 'download must start before the URL is revoked');
  assert.equal(createObjectURL.mock.callCount(), 1);
  assert.deepEqual(JSON.parse(await createdBlob!.text()), { errorMessage: 'boom' });

  await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(revokeObjectURL.mock.callCount(), 1);
  assert.equal(revokeObjectURL.mock.calls[0].arguments[0], 'blob:diagnostic-report');
  assert.equal(events.at(-1), 'revoke:blob:diagnostic-report');
});
