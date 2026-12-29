import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDemoChallenge } from '../src/lib/demo-challenge.js';
import { bindDemoOffer, checkDemoOffer, type DemoOffer } from '../src/lib/demo-signing.js';
import { INITIAL_SERVICES } from '../src/services/sample-services.js';
import type { ServiceEndpoint, ServiceManifest } from '../src/types/service.js';
import type { X402AcceptOption } from '../src/types/x402.js';

const service = INITIAL_SERVICES[0];
const endpoint = service.endpoints[0];
const [accept] = buildDemoChallenge(service, endpoint).accepts;
const start = 1_800_000_000_000;

const errorOf = (result: { error: string } | { validBefore: number }) => {
  assert.ok('error' in result, 'expected an error result');
  return result.error;
};

test('checkDemoOffer rejects a null or shapeless offer instead of throwing', () => {
  const malformed = [
    null,
    undefined,
    42,
    'offer',
    { route: 'whatever', receivedAtMs: start },
    { accept: null, route: 'whatever', receivedAtMs: start },
  ];
  for (const offer of malformed) {
    const result = checkDemoOffer(offer as unknown as DemoOffer, service, endpoint, start);
    assert.match(errorOf(result), /changed/i, JSON.stringify(offer));
  }
});

test('checkDemoOffer rejects a listing with malformed fields without throwing', () => {
  const offer = bindDemoOffer(accept, 'server', service, endpoint, start);
  const cases: Array<[string, DemoOffer, ServiceManifest, ServiceEndpoint]> = [
    ['service without endpoints', offer, { ...service, endpoints: undefined as unknown as ServiceEndpoint[] }, endpoint],
    ['non-string service pay_to', offer, { ...service, pay_to: 123 as unknown as `0x${string}` }, endpoint],
    ['null service pay_to', offer, { ...service, pay_to: null as unknown as `0x${string}` }, endpoint],
    ['numeric endpoint price', offer, service, { ...endpoint, price_usd: 5 as unknown as string }],
    ['null endpoint price', offer, service, { ...endpoint, price_usd: null as unknown as string }],
    ['non-string accept amount', { ...offer, accept: { ...offer.accept, amount: 10 as unknown as string } }, service, endpoint],
    ['null accept amount', { ...offer, accept: { ...offer.accept, amount: null as unknown as string } }, service, endpoint],
    ['numeric accept asset', { ...offer, accept: { ...offer.accept, asset: 5 as unknown as `0x${string}` } }, service, endpoint],
    ['object accept asset', { ...offer, accept: { ...offer.accept, asset: {} as unknown as `0x${string}` } }, service, endpoint],
    ['numeric accept payTo', { ...offer, accept: { ...offer.accept, payTo: 7 as unknown as `0x${string}` } }, service, endpoint],
  ];
  for (const [label, badOffer, badService, badEndpoint] of cases) {
    assert.doesNotThrow(
      () => checkDemoOffer(badOffer, badService, badEndpoint, start),
      label,
    );
    assert.ok('error' in checkDemoOffer(badOffer, badService, badEndpoint, start), label);
  }
});

test('checkDemoOffer still accepts a well-formed offer after the guards', () => {
  const offer = bindDemoOffer(accept, 'server', service, endpoint, start);
  assert.deepEqual(checkDemoOffer(offer, service, endpoint, start), {
    validBefore: start / 1000 + (accept as X402AcceptOption).maxTimeoutSeconds,
  });
});
