import assert from 'node:assert/strict';
import test from 'node:test';
import type { Request, RequestHandler, Response } from 'express';
import { createRequestRateLimiter } from '../server/rate-limit.js';

function request(limiter: RequestHandler, remoteAddress: string, forwardedFor?: string) {
  let continued = false;
  let status = 200;
  let body: unknown;
  const headers = new Map<string, string>();
  const response = {
    status(code: number) { status = code; return response; },
    json(value: unknown) { body = value; },
    setHeader(name: string, value: string) { headers.set(name, value); },
  };
  const req = {
    socket: { remoteAddress },
    headers: { 'x-forwarded-for': forwardedFor },
  };
  limiter(req as unknown as Request, response as unknown as Response, () => { continued = true; });
  return { continued, status, body, headers };
}

test('rate limits each TCP peer and returns the time until the next window', () => {
  let now = 0;
  const limit = createRequestRateLimiter({ peerLimit: 2, processLimit: 10 }, () => now);
  const firstPeer = '192.0.2.1';

  assert.equal(request(limit, firstPeer).continued, true);
  assert.equal(request(limit, firstPeer, '192.0.2.2').continued, true);
  now = 59_500;
  const blocked = request(limit, firstPeer, '192.0.2.3');
  assert.equal(blocked.continued, false);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get('Retry-After'), '1');
  assert.equal(blocked.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(blocked.body, { error: 'Too many requests' });
  assert.equal(request(limit, '192.0.2.4').continued, true);

  now = 60_000;
  assert.equal(request(limit, firstPeer).continued, true);
});

test('rejects invalid rate limit configurations instead of silently disabling limits', () => {
  for (const limits of [
    { peerLimit: 0, processLimit: 10 },
    { peerLimit: 10, processLimit: 0 },
    { peerLimit: -1, processLimit: 10 },
    { peerLimit: 10, processLimit: -1 },
    { peerLimit: NaN, processLimit: 10 },
    { peerLimit: 10, processLimit: Infinity },
    { peerLimit: 1.5, processLimit: 10 },
    { peerLimit: 10, processLimit: 2.5 },
  ]) {
    assert.throws(() => createRequestRateLimiter(limits), /positive integers/i);
  }
});

test('the process cap applies across peers and endpoint quotas remain independent', () => {
  let now = 0;
  const proxy = createRequestRateLimiter({ peerLimit: 1, processLimit: 2 }, () => now);
  const probe = createRequestRateLimiter({ peerLimit: 1, processLimit: 2 }, () => now);

  assert.equal(request(proxy, '192.0.2.1').continued, true);
  assert.equal(request(proxy, '192.0.2.1').status, 429);
  assert.equal(request(proxy, '192.0.2.2').continued, true);
  assert.equal(request(proxy, '192.0.2.3').status, 429);
  assert.equal(request(probe, '192.0.2.3').continued, true);

  now = 60_000;
  assert.equal(request(proxy, '192.0.2.3').continued, true);
});
