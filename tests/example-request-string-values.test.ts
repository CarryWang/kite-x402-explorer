import assert from 'node:assert/strict';
import test from 'node:test';
import { formatExampleRequest, parseExampleRequestInput } from '../src/lib/example-request.ts';

test('example query and header values must be strings', () => {
  const valid = {
    query: { latitude: '52.52', units: '' },
    headers: { Accept: 'application/json', 'X-Api-Version': '2' },
    body: { limit: 10, tags: ['a'], nested: { flag: true } },
  };
  assert.deepEqual(parseExampleRequestInput(formatExampleRequest(valid)), { ok: true, value: valid });

  for (const [input, key] of [
    ['{"query": {"limit": 10}}', 'query'],
    ['{"query": {"filter": null}}', 'query'],
    ['{"query": {"tags": ["a"]}}', 'query'],
    ['{"headers": {"X-Trace": true}}', 'headers'],
    ['{"headers": {"X-Data": {"a": 1}}}', 'headers'],
  ] as const) {
    const result = parseExampleRequestInput(input);
    assert.equal(result.ok, false, input);
    if (!result.ok) assert.match(result.error, new RegExp(`${key} values must be strings`), input);
  }
});

test('example numbers must not overflow and serialize as null', () => {
  for (const input of ['{"body":{"x":1e400}}', '{"body":[{"values":[-1e400]}]}']) {
    const result = parseExampleRequestInput(input);
    assert.equal(result.ok, false, input);
    if (!result.ok) assert.match(result.error, /finite/);
  }

  const valid = { body: { values: [Number.MAX_VALUE, null, '1e400'] } };
  assert.deepEqual(parseExampleRequestInput(formatExampleRequest(valid)), { ok: true, value: valid });
});
