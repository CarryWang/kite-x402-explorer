import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import type { Request, Response } from 'express';
import { createOperationalMetrics } from '../server/operational-metrics.js';

test('operational metrics aggregate each response once with bounded, numeric fields', () => {
  let now = 0;
  const metrics = createOperationalMetrics(() => now);
  const request = {
    originalUrl: '/api/proxy?url=https://fixture.invalid/private-path',
    headers: { 'payment-signature': 'test-only-marker' },
  } as unknown as Request;

  const begin = (statusCode: number) => {
    const response = Object.assign(new EventEmitter(), { statusCode });
    let continued = false;
    metrics.track(request, response as unknown as Response, () => { continued = true; });
    assert.equal(continued, true);
    return response;
  };

  const successful = begin(200);
  const rejected = begin(402);
  assert.equal(metrics.snapshot().requests, 0);
  now = 4;
  successful.emit('finish');
  successful.emit('close');
  now = 7;
  rejected.emit('finish');
  const failed = begin(503);
  now = 18;
  failed.emit('finish');
  const interrupted = begin(200);
  now = 21;
  interrupted.emit('close');
  interrupted.emit('finish');

  const expected = {
    requests: 4,
    clientErrors: 1,
    serverErrors: 1,
    abortedRequests: 1,
    durationMs: { total: 25, max: 11 },
  };
  assert.deepEqual(metrics.snapshot(), expected);
  metrics.snapshot().durationMs.total = 0;
  assert.deepEqual(metrics.snapshot(), expected);
});

test('invalid or backward clock readings do not corrupt operational durations', () => {
  let now = 10;
  const metrics = createOperationalMetrics(() => now);
  const request = {} as Request;
  const begin = () => {
    const response = Object.assign(new EventEmitter(), { statusCode: 200 });
    metrics.track(request, response as unknown as Response, () => {});
    return response;
  };

  const nanClock = begin();
  now = Number.NaN;
  nanClock.emit('finish');

  now = 20;
  const backwardClock = begin();
  now = 15;
  backwardClock.emit('finish');

  now = 20;
  const valid = begin();
  now = 24;
  valid.emit('finish');

  assert.equal(metrics.snapshot().requests, 3);
  assert.deepEqual(metrics.snapshot().durationMs, { total: 4, max: 4 });
});
