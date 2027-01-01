import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { downloadManifestYaml } from '../src/components/builder/ManifestBuilderView.tsx';

interface DownloadStubs {
  anchor: { href: string; download: string; click: () => void; remove: () => void };
  events: string[];
  revoked: string[];
  getCreatedBlob: () => Blob | undefined;
}

function installDownloadStubs(t: TestContext): DownloadStubs {
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  const previousRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  const events: string[] = [];
  let createdBlob: Blob | undefined;
  const anchor = {
    href: '',
    download: '',
    click: () => events.push('click'),
    remove: () => events.push('remove'),
  };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: (tag: string) => {
        assert.equal(tag, 'a');
        events.push('createElement');
        return anchor;
      },
      body: {
        appendChild: (node: unknown) => {
          assert.equal(node, anchor);
          events.push('append');
        },
      },
    },
  });
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: (blob: Blob) => {
      createdBlob = blob;
      events.push('create');
      return 'blob:service-yaml';
    },
  });
  const revoked: string[] = [];
  Object.defineProperty(URL, 'revokeObjectURL', {
    configurable: true,
    value: (url: string) => { revoked.push(url); },
  });
  t.after(() => {
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else Reflect.deleteProperty(globalThis, 'document');
    if (previousCreate) Object.defineProperty(URL, 'createObjectURL', previousCreate);
    else Reflect.deleteProperty(URL, 'createObjectURL');
    if (previousRevoke) Object.defineProperty(URL, 'revokeObjectURL', previousRevoke);
    else Reflect.deleteProperty(URL, 'revokeObjectURL');
  });
  return {
    anchor,
    events,
    revoked,
    getCreatedBlob: () => createdBlob,
  };
}

test('service.yaml download keeps the object URL alive until after the click', async (t: TestContext) => {
  const { anchor, events, revoked, getCreatedBlob } = installDownloadStubs(t);

  downloadManifestYaml('schema: 1\nname: demo\n');

  assert.equal(anchor.href, 'blob:service-yaml');
  assert.equal(anchor.download, 'service.yaml');
  assert.deepEqual(events, ['create', 'createElement', 'append', 'click', 'remove']);
  const createdBlob = getCreatedBlob();
  assert.equal(createdBlob?.type, 'text/yaml');
  assert.equal(await createdBlob?.text(), 'schema: 1\nname: demo\n');
  assert.deepEqual(revoked, [], 'revoking before the download starts can cancel it');

  await new Promise<void>((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(revoked, ['blob:service-yaml']);
});
