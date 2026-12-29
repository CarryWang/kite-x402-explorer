import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BlockHeaderDecoder, copyBlockHeaderValue } from '../src/components/blocks/BlockHeaderDecoder.tsx';

const header = {
  number: 123456,
  hash: '0x' + 'aa'.repeat(32),
  parentHash: '0x' + 'bb'.repeat(32),
  stateRoot: '0x' + 'cc'.repeat(32),
  receiptsRoot: '0x' + 'dd'.repeat(32),
  extraDataHex: '0x1234',
};

test('block header decoder renders each field and copy control or an empty state', () => {
  const html = renderToStaticMarkup(React.createElement(BlockHeaderDecoder, { header }));
  for (const value of ['Decoded Block Header', '#123456', header.hash, header.parentHash,
    header.stateRoot, header.receiptsRoot, header.extraDataHex]) {
    assert.ok(html.includes(value), value);
  }
  assert.equal((html.match(/<button[^>]*>.*?Copy.*?<\/button>/gs) ?? []).length, 6);

  const empty = renderToStaticMarkup(React.createElement(BlockHeaderDecoder, {}));
  assert.match(empty, /No block header selected for decoding/);
});

test('clipboard helper reports success only after the browser accepts the write', async () => {
  let written = '';
  assert.equal(await copyBlockHeaderValue(header.hash, {
    writeText: async (value) => { written = value; },
  }), true);
  assert.equal(written, header.hash);
});

test('clipboard helper reports failure without throwing when the clipboard is unavailable', async () => {
  assert.equal(await copyBlockHeaderValue(header.hash, undefined), false);
  assert.equal(await copyBlockHeaderValue(header.hash, {}), false);
  assert.equal(await copyBlockHeaderValue(header.hash, {
    writeText: async () => { throw new Error('Clipboard permission denied'); },
  }), false);
  assert.equal(await copyBlockHeaderValue(header.hash, {
    writeText: () => { throw new Error('Clipboard unavailable'); },
  }), false);
});
