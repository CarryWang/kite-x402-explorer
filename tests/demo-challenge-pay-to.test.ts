import assert from 'node:assert/strict';
import test from 'node:test';
import { buildDemoChallenge } from '../src/lib/demo-challenge.js';
import { INITIAL_SERVICES } from '../src/services/sample-services.js';
import type { ServiceManifest } from '../src/types/service.js';

const base = INITIAL_SERVICES[0];
const endpoint = base.endpoints[0];

function challengeWithPayTo(payTo: unknown) {
  return buildDemoChallenge({ ...base, pay_to: payTo as ServiceManifest['pay_to'] }, endpoint);
}

test('demo challenges reject zero, malformed and missing pay-to addresses', () => {
  for (const payTo of [
    `0x${'0'.repeat(40)}`,
    '0x123',
    'not-an-address',
    '',
    null,
    undefined,
  ]) {
    assert.throws(
      () => challengeWithPayTo(payTo),
      /valid nonzero pay-to address/,
      JSON.stringify(payTo),
    );
  }
});

test('demo challenges keep valid nonzero pay-to addresses unchanged', () => {
  const mixedCase = `0x${'aB'.repeat(20)}`;
  const challenge = challengeWithPayTo(mixedCase);
  assert.equal(challenge.accepts[0].payTo, mixedCase);
});
