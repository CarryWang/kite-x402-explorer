import test from 'node:test';
import assert from 'node:assert/strict';
import { checkFacilitator, checkRpc } from '../src/services/testnet-checks.js';

const byteLimit = 65_536;
const encoder = new TextEncoder();
const capability = { x402Version: 2, scheme: 'exact', network: 'eip155:2368' };
const fetchResponse = (response: Response) => (async () => response) as typeof fetch;

function streamedJson(value: unknown, chunkSize: number) {
  const bytes = encoder.encode(JSON.stringify(value));
  const observation = { pulls: 0, cancelled: false };
  let offset = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (offset === bytes.byteLength) {
        controller.close();
        return;
      }
      const end = Math.min(offset + chunkSize, bytes.byteLength);
      controller.enqueue(bytes.subarray(offset, end));
      observation.pulls++;
      offset = end;
    },
    cancel() { observation.cancelled = true; },
  }, { highWaterMark: 0 });
  return { response: new Response(body), observation, bytes: bytes.byteLength };
}

test('oversized diagnostic streams stop reading and cancel before consuming the remaining body', async () => {
  const input = streamedJson({ kinds: [capability], padding: 'x'.repeat(160_000) }, 32_768);
  await assert.rejects(checkFacilitator(fetchResponse(input.response)), /Diagnostic response too large/);
  // 第三块越过64KiB后必须停止；不能完整缓冲大响应再检查长度。
  assert.equal(input.observation.pulls, 3);
  assert.equal(input.observation.cancelled, true);
});

test('facilitator diagnostics bound UTF-8 response bytes instead of JavaScript characters', async () => {
  const value = { kinds: [capability], padding: '界'.repeat(25_000) };
  assert.ok(JSON.stringify(value).length < byteLimit);
  const input = streamedJson(value, 4096);
  assert.ok(input.bytes > byteLimit);
  await assert.rejects(checkFacilitator(fetchResponse(input.response)), /Diagnostic response too large/);
  assert.equal(input.observation.cancelled, true);
});

test('RPC diagnostics use the same byte limit before accepting otherwise valid chain evidence', async () => {
  const input = streamedJson([
    { jsonrpc: '2.0', id: 1, result: '0x940', padding: '界'.repeat(25_000) },
    { jsonrpc: '2.0', id: 2, result: '0x10' },
  ], 4096);
  await assert.rejects(checkRpc(fetchResponse(input.response)), /Diagnostic response too large/);
  assert.equal(input.observation.cancelled, true);
});

test('a valid diagnostic response at exactly 64KiB remains accepted', async () => {
  const value = { kinds: [capability], padding: '€' };
  value.padding += 'x'.repeat(byteLimit - encoder.encode(JSON.stringify(value)).byteLength);
  const input = streamedJson(value, 32_768);
  assert.equal(input.bytes, byteLimit);
  assert.equal((await checkFacilitator(fetchResponse(input.response))).status, 'passed');
  assert.equal(input.observation.cancelled, false);
});

test('small responses split across UTF-8 bytes retain valid diagnostic evidence', async () => {
  const input = streamedJson({ kinds: [capability], note: '测试诊断' }, 1);
  const result = await checkFacilitator(fetchResponse(input.response));
  assert.equal(result.status, 'passed');
  assert.equal(result.scope, 'live-readonly');
  assert.equal(input.observation.cancelled, false);
});

test('response stream failures remain failures with the original transport error', async () => {
  const failure = new Error('Fixture stream disconnected');
  const response = new Response(new ReadableStream<Uint8Array>({ start(controller) { controller.error(failure); } }));
  await assert.rejects(checkFacilitator(fetchResponse(response)), (error) => error === failure);
});

test('non-success HTTP responses remain rejected without consuming diagnostic evidence', async () => {
  let pulls = 0;
  const body = new ReadableStream<Uint8Array>({ pull() { pulls++; } }, { highWaterMark: 0 });
  await assert.rejects(checkFacilitator(fetchResponse(new Response(body, { status: 503 }))), /HTTP 503/);
  assert.equal(pulls, 0);
  await body.cancel();
});
