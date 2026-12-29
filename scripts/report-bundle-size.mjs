import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';

const directory = join('dist', 'assets');
const totals = new Map([
  ['.js', {limit: 250 * 1024, files: 0, bytes: 0, gzipBytes: 0}],
  ['.css', {limit: 3 * 1024, files: 0, bytes: 0, gzipBytes: 0}],
]);

for (const entry of readdirSync(directory, {recursive: true})) {
  const total = totals.get(extname(entry));
  if (!total) continue;
  const asset = readFileSync(join(directory, entry));
  total.files++;
  total.bytes += asset.byteLength;
  total.gzipBytes += gzipSync(asset).byteLength;
}

for (const [extension, {limit, files, bytes, gzipBytes}] of totals) {
  assert.ok(files > 0 && bytes > 0, `Expected nonempty ${extension} bundles in ${directory}`);
  console.log(`${extension} ${files} files, ${bytes} bytes, ${gzipBytes} gzip bytes (limit ${limit})`);
  if (gzipBytes > limit) {
    console.error(`${extension} exceeds gzip budget by ${gzipBytes - limit} bytes`);
    process.exitCode = 1;
  }
}
