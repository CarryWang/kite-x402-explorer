import assert from 'node:assert/strict';
import test from 'node:test';
import { parseServerConfig } from '../server/config.js';

test('server config rejects malformed registered service base_url delimiters', () => {
  for (const url of [
    'https://service.example?',
    'https://service.example#',
    'https://service.example:',
    'https://service.example\\path',
    'http://service.example',
    'https://user:pass@service.example',
    'https://service.example?token=secret',
    'https://service.example#section',
    'not a URL',
  ]) {
    assert.throws(() => parseServerConfig({}, [url]), /base_url/, url);
  }
});

test('server config still normalizes valid registered service base_url paths', () => {
  const config = parseServerConfig({}, ['https://service.example/api', 'https://service.example/other']);
  assert.deepEqual(config.allowedOrigins, [
    'https://service.example',
    'https://facilitator.pieverse.io',
  ]);
});
