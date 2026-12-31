import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDemoChallenge } from '../src/lib/demo-challenge.js';
import { bindDemoOffer, checkDemoOffer } from '../src/lib/demo-signing.js';
import { INITIAL_SERVICES } from '../src/services/sample-services.js';
import type { ServiceManifest } from '../src/types/service.js';

const service = INITIAL_SERVICES[0];
const endpoint = service.endpoints[0];

function withPrice(price: string, overrides: Partial<ServiceManifest> = {}) {
  const item = { ...endpoint, price_usd: price };
  return { service: { ...service, ...overrides, endpoints: [item] }, endpoint: item };
}

test('demo challenges reject zero-priced endpoints instead of issuing a zero-amount offer', () => {
  for (const price of ['0', '0.0', '0.00']) {
    const { service: target, endpoint: item } = withPrice(price);
    assert.throws(
      () => buildDemoChallenge(target, item),
      /greater than zero/,
      price,
    );
  }
});

test('the smallest positive representable price still produces a signable offer', () => {
  for (const { price, network } of [
    { price: '0.000001', network: 'eip155:2366' },
    { price: '0.000000000000000001', network: 'eip155:2368' },
  ]) {
    const { service: target, endpoint: item } = withPrice(price, { network: network as ServiceManifest['network'] });
    const [accept] = buildDemoChallenge(target, item).accepts;
    assert.equal(accept.amount, '1');
    const start = 1_800_000_000_000;
    const offer = bindDemoOffer(accept, 'server', target, item, start);
    assert.deepEqual(checkDemoOffer(offer, target, item, start), { validBefore: start / 1000 + 60 });
  }
});
