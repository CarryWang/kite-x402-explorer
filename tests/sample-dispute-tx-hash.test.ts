import assert from 'node:assert/strict';
import test from 'node:test';
import { INITIAL_SERVICES } from '../src/services/sample-services.ts';

test('sample dispute challenge example uses a 32-byte transaction hash', () => {
  const service = INITIAL_SERVICES.find((entry) => entry.name === 'kite-agent-dispute-arbiter');
  assert.ok(service);
  const endpoint = service.endpoints.find(
    (entry) => entry.method === 'POST' && entry.path === '/v1/dispute/challenge',
  );
  assert.ok(endpoint);
  const body = endpoint.example_request?.body as { tx_hash?: unknown } | undefined;
  assert.equal(typeof body?.tx_hash, 'string');
  assert.match(body!.tx_hash as string, /^0x[0-9a-fA-F]{64}$/);
  assert.doesNotMatch(body!.tx_hash as string, /^0x0{64}$/);
});
