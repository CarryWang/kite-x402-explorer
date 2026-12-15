import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

// Uses only Node built-ins so it can also run inside the production image.
const baseUrl = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3001';

function request(path, options = {}) {
  return fetch(new URL(path, baseUrl), {
    ...options,
    signal: AbortSignal.timeout(2000),
  });
}

async function waitForServer() {
  let lastError;
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      const response = await request('/api/health');
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('cache-control'), 'no-store');
      const health = await response.json();
      assert.equal(health.status, 'online');
      assert.equal(health.service, 'kite-x402-explorer-proxy');
      return;
    } catch (error) {
      lastError = error;
      await delay(250);
    }
  }
  throw new Error(`Production server did not become healthy at ${baseUrl}`, { cause: lastError });
}

await waitForServer();

const readiness = await request('/api/ready');
assert.equal(readiness.status, 200);
assert.equal(readiness.headers.get('cache-control'), 'no-store');
assert.deepEqual(await readiness.json(), { status: 'ready', registrySource: 'demo' });

async function readMetrics() {
  const response = await request('/api/metrics');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return response.json();
}

const baselineMetrics = await readMetrics();
const afterScrape = await readMetrics();
assert.deepEqual(afterScrape, baselineMetrics, 'Metrics scrapes do not count as API requests');

const methodResponse = await request('/api/proxy', { method: 'DELETE' });
assert.equal(methodResponse.status, 405);
assert.equal(methodResponse.headers.get('allow'), 'GET, HEAD, POST');

const mediaResponse = await request('/api/proxy', {
  method: 'POST',
  headers: { 'Content-Type': 'text/plain' },
  body: 'unparsed body',
});
assert.equal(mediaResponse.status, 415);

const oversizedResponse = await request('/api/proxy', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ value: 'x'.repeat(64 * 1024) }),
});
assert.equal(oversizedResponse.status, 413);
assert.match(oversizedResponse.headers.get('content-type') || '', /application\/json/);

const servicesResponse = await request('/api/services');
assert.equal(servicesResponse.status, 200);
const { count, services } = await servicesResponse.json();
assert.ok(count > 0, 'The bundled service registry should be available');
assert.equal(count, services.length);

const missingProbeResponse = await request('/api/probe/no-such-service');
assert.equal(missingProbeResponse.status, 404);
const missingProbe = await missingProbeResponse.json();
assert.deepEqual({kind:missingProbe.kind,source:missingProbe.source,
  serviceName:missingProbe.serviceName,reason:missingProbe.reason},
{kind:'unavailable',source:'none',serviceName:'no-such-service',reason:'target_missing'});
assert.ok(Number.isFinite(Date.parse(missingProbe.checkedAt)));

const validationResponse = await request('/api/validate-manifest', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ yaml: JSON.stringify(services[0]) }),
});
assert.equal(validationResponse.status, 200);
const validation = await validationResponse.json();
assert.equal(validation.success, true, JSON.stringify(validation));

const challengeResponse = await request(`/api/mock-x402/${services[0].name}${services[0].endpoints[0].path}`);
assert.equal(challengeResponse.status, 402);
assert.ok(challengeResponse.headers.get('payment-required'));
await challengeResponse.text();

const metrics = await readMetrics();
assert.deepEqual(Object.keys(metrics).sort(), ['abortedRequests', 'clientErrors', 'durationMs', 'requests', 'serverErrors']);
assert.deepEqual(Object.keys(metrics.durationMs).sort(), ['max', 'total']);
for (const value of [metrics.requests, metrics.clientErrors, metrics.serverErrors, metrics.abortedRequests,
  metrics.durationMs.total, metrics.durationMs.max]) {
  assert.ok(Number.isSafeInteger(value) && value >= 0);
}
assert.equal(metrics.requests - baselineMetrics.requests, 7);
assert.equal(metrics.clientErrors - baselineMetrics.clientErrors, 5);
assert.equal(metrics.serverErrors, baselineMetrics.serverErrors);
assert.equal(metrics.abortedRequests, baselineMetrics.abortedRequests);
assert.ok(metrics.durationMs.total >= baselineMetrics.durationMs.total);
assert.ok(metrics.durationMs.max <= metrics.durationMs.total);

const pageResponse = await request('/');
assert.equal(pageResponse.status, 200);
assert.match(pageResponse.headers.get('content-type') || '', /text\/html/);
const csp = pageResponse.headers.get('content-security-policy') || '';
assert.match(csp, /frame-ancestors 'none'/);
assert.match(csp, /object-src 'none'/);
assert.match(csp, /connect-src 'self' https:\/\/rpc-testnet\.gokite\.ai https:\/\/facilitator\.pieverse\.io/);
assert.equal(pageResponse.headers.get('x-content-type-options'), 'nosniff');
assert.equal(pageResponse.headers.get('x-frame-options'), 'DENY');
assert.equal(pageResponse.headers.get('referrer-policy'), 'no-referrer');
assert.equal(pageResponse.headers.get('x-powered-by'), null);
const html = await pageResponse.text();
assert.match(html, /<div id="root">/);
const scriptPath = html.match(/src="([^"]+\.js)"/)?.[1];
assert.ok(scriptPath, 'The built page should reference a JavaScript bundle');
const scriptResponse = await request(scriptPath);
assert.equal(scriptResponse.status, 200);
assert.match(scriptResponse.headers.get('content-type') || '', /javascript/);
assert.ok((await scriptResponse.text()).length > 0);

const unlistedOrigin = 'https://unlisted.example';
const corsResponse = await request('/api/health', { headers: { Origin: unlistedOrigin } });
assert.equal(corsResponse.status, 200);
assert.equal(corsResponse.headers.get('access-control-allow-origin'), null);
assert.equal(corsResponse.headers.get('access-control-allow-credentials'), null);
assert.match(corsResponse.headers.get('vary') || '', /\bOrigin\b/i);
assert.match(corsResponse.headers.get('content-security-policy') || '', /\bsandbox\b/);
await corsResponse.arrayBuffer();

const allowedOrigin = process.env.SMOKE_CORS_ORIGIN;
if (allowedOrigin) {
  const corsHeaders = { Origin: allowedOrigin };
  const preflight = await request('/api/proxy', {
    method: 'OPTIONS',
    headers: { ...corsHeaders, 'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,payment-signature,x-unlisted' },
  });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get('access-control-allow-origin'), allowedOrigin);
  assert.deepEqual(preflight.headers.get('access-control-allow-methods')?.split(','), ['GET', 'HEAD', 'POST']);
  const headers = preflight.headers.get('access-control-allow-headers')?.toLowerCase().split(',');
  assert.deepEqual(headers, ['accept', 'content-type', 'payment-signature']);
  const challenge = await request(`/api/mock-x402/${services[0].name}`, { headers: corsHeaders });
  assert.equal(challenge.status, 402);
  assert.equal(challenge.headers.get('access-control-allow-origin'), allowedOrigin);
  assert.match(challenge.headers.get('access-control-expose-headers') || '', /Payment-Required/i);
  assert.equal(challenge.headers.get('access-control-allow-credentials'), null);
  await challenge.arrayBuffer();
}

console.log('Production smoke checks passed: proxy boundaries, liveness, readiness, registry, manifest validation, x402 challenge, API metrics, browser security, and SPA assets.');
