import assert from 'node:assert/strict';
import test from 'node:test';
import { createUnfundedSellerFixture, FIXTURE_AUTHORIZATION } from './fixtures/unfunded-seller.ts';

function sellerRequest(authorization?: string): Request {
  return new Request('https://seller-fixture.invalid/', {
    headers: authorization === undefined ? {} : {'PAYMENT-SIGNATURE': authorization},
  });
}

test('the unfunded seller challenges the caller and stops before local settlement on 502', async () => {
  const seller = createUnfundedSellerFixture({
    upstreamStatus: 502,
    settleLocally: () => assert.fail('The seller must not attempt local settlement after upstream failure'),
  });

  const challenge = seller.handle(sellerRequest());
  assert.equal(challenge.status, 402);
  const challengeHeader = challenge.headers.get('payment-required');
  assert.ok(challengeHeader);
  assert.deepEqual(JSON.parse(Buffer.from(challengeHeader, 'base64').toString('utf8')), {
    x402Version: 2,
    accepts: [],
    scope: 'test-fixture',
  });
  assert.deepEqual(seller.events(), ['challenge']);

  const failure = seller.handle(sellerRequest(FIXTURE_AUTHORIZATION));
  assert.equal(failure.status, 502);
  assert.equal(failure.headers.get('payment-response'), null);
  assert.deepEqual(await failure.json(), {
    scope: 'test-fixture',
    settlementVerified: false,
    error: 'upstream_unreachable',
    settledLocally: false,
  });
  assert.deepEqual(seller.events(), ['challenge', 'authorization_accepted', 'upstream_failed']);
});

test('unrecognized authorization stays outside the upstream and settlement stages', () => {
  const seller = createUnfundedSellerFixture({
    upstreamStatus: 200,
    settleLocally: () => assert.fail('Unrecognized authorization reached local settlement'),
  });
  const response = seller.handle(sellerRequest('unrecognized-test-authorization'));
  assert.equal(response.status, 400);
  assert.deepEqual(seller.events(), ['authorization_rejected']);
});

test('the successful upstream control calls the local settlement hook', async () => {
  let settlementCalls = 0;
  const seller = createUnfundedSellerFixture({
    upstreamStatus: 200,
    settleLocally: () => { settlementCalls++; },
  });
  const response = seller.handle(sellerRequest(FIXTURE_AUTHORIZATION));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('payment-response'), null);
  assert.equal(settlementCalls, 1);
  assert.deepEqual(seller.events(), ['authorization_accepted', 'upstream_succeeded', 'local_settlement_attempted']);
  assert.deepEqual(await response.json(), {
    scope: 'test-fixture',
    settlementVerified: false,
    settledLocally: true,
  });
});

test('an upstream 502 leaves the test ledger balances and transfer log unchanged', async () => {
  const ledger = {buyerBalance: 100n, sellerBalance: 20n, transfers: [] as bigint[]};
  const openingLedger = structuredClone(ledger);
  const amount = 7n;
  const settleLocally = () => {
    ledger.buyerBalance -= amount;
    ledger.sellerBalance += amount;
    ledger.transfers.push(amount);
  };

  const failingSeller = createUnfundedSellerFixture({upstreamStatus: 502, settleLocally});
  const failure = failingSeller.handle(sellerRequest(FIXTURE_AUTHORIZATION));
  assert.equal(failure.status, 502);
  assert.deepEqual(failingSeller.events(), ['authorization_accepted', 'upstream_failed']);
  assert.deepEqual(ledger, openingLedger, 'Upstream failure must leave the test ledger unchanged');
  const evidence = await failure.json();
  assert.equal(evidence.scope, 'test-fixture');
  assert.equal(evidence.settlementVerified, false);

  // Exercise the same settlement hook against the same ledger with a successful upstream.
  const controlSeller = createUnfundedSellerFixture({upstreamStatus: 200, settleLocally});
  const control = controlSeller.handle(sellerRequest(FIXTURE_AUTHORIZATION));
  assert.equal(control.status, 200);
  assert.deepEqual(ledger, {
    buyerBalance: openingLedger.buyerBalance - amount,
    sellerBalance: openingLedger.sellerBalance + amount,
    transfers: [amount],
  });
});
