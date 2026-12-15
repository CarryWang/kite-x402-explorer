// Opaque test marker with no signing material.
export const FIXTURE_AUTHORIZATION = 'unfunded-seller-fixture';

type SellerEvent =
  | 'challenge'
  | 'authorization_rejected'
  | 'authorization_accepted'
  | 'upstream_failed'
  | 'upstream_succeeded'
  | 'local_settlement_attempted';

interface SellerFixtureOptions {
  upstreamStatus: 200 | 502;
  settleLocally: () => void;
}

const evidence = {scope: 'test-fixture', settlementVerified: false} as const;
const challengeHeader = Buffer.from(JSON.stringify({
  x402Version: 2,
  accepts: [],
  scope: evidence.scope,
})).toString('base64');

export function createUnfundedSellerFixture({upstreamStatus, settleLocally}: SellerFixtureOptions) {
  const events: SellerEvent[] = [];

  function handle(request: Request): Response {
    const authorization = request.headers.get('payment-signature');
    if (authorization === null) {
      events.push('challenge');
      return Response.json({...evidence, error: 'payment_required'}, {
        status: 402,
        headers: {'PAYMENT-REQUIRED': challengeHeader},
      });
    }
    if (authorization !== FIXTURE_AUTHORIZATION) {
      events.push('authorization_rejected');
      return Response.json({...evidence, error: 'invalid_fixture_authorization'}, {status: 400});
    }

    events.push('authorization_accepted');
    if (upstreamStatus === 502) {
      events.push('upstream_failed');
      return Response.json({...evidence, error: 'upstream_unreachable', settledLocally: false}, {status: 502});
    }

    events.push('upstream_succeeded', 'local_settlement_attempted');
    settleLocally();
    return Response.json({...evidence, settledLocally: true});
  }

  return {handle, events: (): readonly SellerEvent[] => [...events]};
}
