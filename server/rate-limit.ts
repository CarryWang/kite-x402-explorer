import type { RequestHandler } from 'express';

const WINDOW_MS = 60_000;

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

  let windowEndsAt = 0;
  let totalRequests = 0;
  const requestsByPeer = new Map<string, number>();

  return (request, response, next) => {
    const time = now();
    if (time >= windowEndsAt) {
      windowEndsAt = time + WINDOW_MS;
      totalRequests = 0;
      requestsByPeer.clear();
    }

    const peer = request.socket.remoteAddress ?? 'unknown';
    const peerRequests = requestsByPeer.get(peer) ?? 0;
    if (peerRequests >= peerLimit || totalRequests >= processLimit) {
      response.setHeader('Retry-After', String(Math.ceil((windowEndsAt - time) / 1000)));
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
