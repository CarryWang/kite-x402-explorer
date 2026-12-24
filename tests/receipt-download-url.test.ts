import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  downloadBatchReceiptsAsJson,
  downloadReceiptAsJson,
} from '../src/lib/receipt-exporter.js';
import type { PaymentProofRecord } from '../src/types/proof.js';

const address = '0x' + '11'.repeat(20);
const proof: PaymentProofRecord = {
  id: 'proof-1', timestamp: '2026-12-01T00:00:00Z', serviceName: 'weather', serviceDisplayName: 'Weather',
  endpointPath: '/', httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD',
  tokenAddress: address, amountFormatted: '1 pieUSD', amountRaw: '1000',
  payerAddress: address, payToAddress: address, status: 'simulated', responseStatus: 200,
};

function setupDownloadHarness(t: TestContext) {
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const previousCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
  const previousRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
  const events: string[] = [];
  const anchors: Array<{ href: string; download: string; click: () => void; remove: () => void }> = [];
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      createElement: () => {
        const anchor = {
          href: '',
          download: '',
          click: () => events.push('click'),
          remove: () => events.push('remove'),
        };
        anchors.push(anchor);
        return anchor;
      },
      body: {
        appendChild: (node: unknown) => {
          events.push('append');
          return node;
        },
        removeChild: (node: unknown) => {
          events.push('remove');
          return node;
        },
      },
    },
  });
  const revoked: string[] = [];
  Object.defineProperty(URL, 'createObjectURL', {
    configurable: true,
    value: () => 'blob:receipt-download',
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
  return { events, anchors, revoked };
}

test('single receipt download keeps the object URL alive until after the click', async (t) => {
  const { events, anchors, revoked } = setupDownloadHarness(t);

  downloadReceiptAsJson(proof);

  assert.equal(anchors.length, 1);
  assert.equal(anchors[0].href, 'blob:receipt-download');
  assert.match(anchors[0].download, /^x402-receipt-weather-.*\.json$/);
  assert.deepEqual(events, ['append', 'click', 'remove']);
  assert.deepEqual(revoked, [], 'revoking before the deferred download starts can cancel it');
  await new Promise<void>((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(revoked, ['blob:receipt-download']);
});

test('batch receipt download keeps the object URL alive until after the click', async (t) => {
  const { events, anchors, revoked } = setupDownloadHarness(t);

  downloadBatchReceiptsAsJson([proof]);

  assert.equal(anchors.length, 1);
  assert.equal(anchors[0].href, 'blob:receipt-download');
  assert.match(anchors[0].download, /^kite-x402-audit-proofs-\d{4}-\d{2}-\d{2}\.json$/);
  assert.deepEqual(events, ['append', 'click', 'remove']);
  assert.deepEqual(revoked, [], 'revoking before the deferred download starts can cancel it');
  await new Promise<void>((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(revoked, ['blob:receipt-download']);
});
