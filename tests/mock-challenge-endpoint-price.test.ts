import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { buildDemoChallenge, findDemoEndpoint } from '../src/lib/demo-challenge.ts';
import { usdToAtomicUnits } from '../src/lib/price-units.ts';
import { INITIAL_SERVICES } from '../src/services/sample-services.ts';
import { KITE_CHAINS } from '../src/types/kite.ts';
import type { X402ChallengePayload } from '../src/types/x402.ts';

// Every listed endpoint, with the price the directory shows for it.
const endpoints = INITIAL_SERVICES.flatMap((service) =>
  service.endpoints.map((endpoint) => ({ service, endpoint }))
);

async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

let child: ChildProcess;
let baseUrl: string;

before(async () => {
  const port = await freePort();
  baseUrl = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['--import', 'tsx', 'server/index.ts'], {
    env: { ...process.env, PORT: String(port), REGISTRY_SOURCE: 'demo' },
    stdio: 'ignore',
  });
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    try {
      if ((await fetch(`${baseUrl}/api/health`)).ok) return;
    } catch {
      // not listening yet
    }
    await delay(200);
  }
  throw new Error('demo server did not start');
});

after(() => {
  child?.kill();
});

async function challengeFor(serviceName: string, method: string, path: string) {
  const response = await fetch(`${baseUrl}/api/mock-x402/${serviceName}${path}`, { method });
  const header = response.headers.get('payment-required');
  await response.text();
  return {
    status: response.status,
    challenge: header
      ? (JSON.parse(Buffer.from(header, 'base64').toString('utf8')) as X402ChallengePayload)
      : undefined,
  };
}

test('the demo 402 asks for each endpoint\'s listed price, not one fixed amount', async () => {
  // The sample directory lists several different prices; a fixed amount cannot match them all.
  assert.ok(new Set(endpoints.map(({ endpoint }) => endpoint.price_usd)).size > 1);
  for (const { service, endpoint } of endpoints) {
    const { status, challenge } = await challengeFor(service.name, endpoint.method, endpoint.path);
    assert.equal(status, 402, `${service.name} ${endpoint.method} ${endpoint.path}`);
    const chain = KITE_CHAINS[service.network];
    assert.equal(
      challenge?.accepts[0].amount,
      usdToAtomicUnits(endpoint.price_usd, chain.assetDecimals),
      `${service.name} ${endpoint.path} is listed at $${endpoint.price_usd}`
    );
  }
});

test('a $0.01 endpoint is charged 10x a $0.001 one', async () => {
  const scan = INITIAL_SERVICES.find((s) => s.name === 'evm-security-scan')!;
  const scanEndpoint = scan.endpoints.find((e) => e.price_usd === '0.01')!;
  const { challenge } = await challengeFor(scan.name, scanEndpoint.method, scanEndpoint.path);
  const units = BigInt(challenge!.accepts[0].amount);
  const decimals = KITE_CHAINS[scan.network].assetDecimals;
  assert.equal(units, 10n ** BigInt(decimals) / 100n);
});

test('requests for unlisted services or endpoints are not charged someone else\'s price', async () => {
  const [service] = INITIAL_SERVICES;
  const listed = service.endpoints[0];
  assert.equal((await challengeFor('no-such-service', listed.method, listed.path)).status, 404);
  assert.equal((await challengeFor(service.name, listed.method, '/v1/not-listed')).status, 404);
  assert.equal((await challengeFor(service.name, listed.method, '/v1/not-listed/healthz')).status, 404);
  const otherMethod = listed.method === 'GET' ? 'DELETE' : 'GET';
  assert.equal((await challengeFor(service.name, otherMethod, listed.path)).status, 404);
  // Free health checks keep working.
  const health = await fetch(`${baseUrl}/api/mock-x402/${service.name}/healthz`);
  assert.equal(health.status, 200);
  await health.text();
});

test('buildDemoChallenge uses the chain\'s token, domain and the endpoint price', () => {
  for (const { service, endpoint } of endpoints) {
    const chain = KITE_CHAINS[service.network];
    const [accept] = buildDemoChallenge(service, endpoint).accepts;
    assert.equal(accept.network, service.network);
    assert.equal(accept.asset, chain.assetAddress);
    assert.equal(accept.payTo, service.pay_to);
    assert.deepEqual(accept.extra, chain.eip712Domain && {
      name: chain.eip712Domain.name, version: chain.eip712Domain.version,
    });
    assert.equal(accept.amount, usdToAtomicUnits(endpoint.price_usd, chain.assetDecimals));
  }
});

test('findDemoEndpoint matches method and path with or without the leading slash', () => {
  const [service] = INITIAL_SERVICES;
  const listed = service.endpoints[0];
  assert.equal(findDemoEndpoint(service, listed.method.toLowerCase(), listed.path.slice(1)), listed);
  assert.equal(findDemoEndpoint(service, listed.method, listed.path), listed);
  assert.equal(findDemoEndpoint(service, listed.method, '/v1/not-listed'), undefined);
});
