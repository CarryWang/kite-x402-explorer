import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

const directory = join('dist', 'assets');
const totals = new Map([
  ['.js', {files: 0, bytes: 0, gzipBytes: 0}],
  ['.css', {files: 0, bytes: 0, gzipBytes: 0}],
]);

for (const entry of readdirSync(directory, {withFileTypes: true})) {
  const total = totals.get(extname(entry.name));
  if (!entry.isFile() || !total) continue;
  const asset = readFileSync(join(directory, entry.name));
  total.files++;
  total.bytes += asset.byteLength;
  total.gzipBytes += gzipSync(asset).byteLength;
}

for (const [extension, {files, bytes, gzipBytes}] of totals) {
  assert.ok(files > 0 && bytes > 0, `Expected nonempty ${extension} bundles in ${directory}`);
  console.log(`${extension} ${files} files, ${bytes} bytes, ${gzipBytes} gzip bytes`);
}
