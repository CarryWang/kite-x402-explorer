import type { RequestHandler } from 'express';

export function createOperationalMetrics(now = () => performance.now()) {
  let requests = 0;
  let clientErrors = 0;
  let serverErrors = 0;
  let abortedRequests = 0;
  let totalDurationMs = 0;
  let maxDurationMs = 0;

  function record(startedAt: number, status: number | null) {
    const elapsed = now() - startedAt;
    const durationMs = Number.isFinite(elapsed) && elapsed >= 0 ? Math.round(elapsed) : 0;
    requests++;
    if (status === null) abortedRequests++;
    else if (status >= 500) serverErrors++;
    else if (status >= 400) clientErrors++;
    const nextTotal = totalDurationMs + durationMs;
    totalDurationMs = Number.isFinite(nextTotal) ? nextTotal : Number.MAX_VALUE;
    maxDurationMs = Math.max(maxDurationMs, durationMs);
  }

  const track: RequestHandler = (_request, response, next) => {
    const startedAt = now();

    function finish() {
      response.off('close', close);
      record(startedAt, response.statusCode);
    }

    function close() {
      response.off('finish', finish);
      record(startedAt, null);
    }

    response.once('finish', finish);
    response.once('close', close);
    next();
  };

  function snapshot() {
    return {
      requests,
      clientErrors,
      serverErrors,
      abortedRequests,
      durationMs: { total: totalDurationMs, max: maxDurationMs },
    };
  }

  return { track, snapshot };
}
