import type { RequestHandler } from 'express';

const WINDOW_MS = 60_000;
const MAX_RETRY_AFTER_SECONDS = Math.ceil(WINDOW_MS / 1000);

interface RateLimits {
  peerLimit: number;
  processLimit: number;
}

export function createRequestRateLimiter(
  { peerLimit, processLimit }: RateLimits,
  now = () => performance.now(),
): RequestHandler {
  if (!Number.isSafeInteger(peerLimit) || peerLimit <= 0 ||
      !Number.isSafeInteger(processLimit) || processLimit <= 0) {
    throw new RangeError('Rate limits must be positive integers');
  }

  let windowStarted = false;
  let windowEndsAt = 0;
  let totalRequests = 0;
  const requestsByPeer = new Map<string, number>();

  return (request, response, next) => {
    const time = now();
    if (!Number.isFinite(time)) {
      throw new RangeError('Rate limit clock must return a finite timestamp');
    }
    if (!windowStarted || time >= windowEndsAt) {
      windowStarted = true;
      windowEndsAt = time + WINDOW_MS;
      totalRequests = 0;
      requestsByPeer.clear();
    } else if (time < windowEndsAt - WINDOW_MS) {
      // Pull the deadline back on backward clock steps without clearing active quotas.
      windowEndsAt = time + WINDOW_MS;
    }

    const peer = request.socket.remoteAddress ?? 'unknown';
    const peerRequests = requestsByPeer.get(peer) ?? 0;
    if (peerRequests >= peerLimit || totalRequests >= processLimit) {
      const retryAfterSeconds = Math.min(
        MAX_RETRY_AFTER_SECONDS,
        Math.max(1, Math.ceil((windowEndsAt - time) / 1000)),
      );
      response.setHeader('Retry-After', String(retryAfterSeconds));
      response.setHeader('Cache-Control', 'no-store');
      response.status(429).json({ error: 'Too many requests' });
      return;
    }

    // The process limit also bounds the number of peer entries in each window.
    totalRequests++;
    requestsByPeer.set(peer, peerRequests + 1);
    next();
  };
}
