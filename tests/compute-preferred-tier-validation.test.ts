import assert from 'node:assert/strict';
import test from 'node:test';
import {
  routeComputeRequest,
  type ComputeRoutingRequest,
} from '../src/lib/compute-tier-router.ts';

const PAYER = '0x1234567890123456789012345678901234567890' as const;

function request(overrides: Partial<ComputeRoutingRequest> = {}): ComputeRoutingRequest {
  return {
    requestId: 'req_preferred_tier',
    payer: PAYER,
    promptTokens: 100,
    maxCompletionTokens: 10,
    maxBudgetUnits: 10_000_000_000_000_000n,
    ...overrides,
  };
}

test('unknown preferred tiers are rejected instead of routing to another tier', () => {
  for (const preferredTier of ['bogus', '', 'NANO', 'toString', '__proto__', null]) {
    const decision = routeComputeRequest(request({
      preferredTier: preferredTier as unknown as ComputeRoutingRequest['preferredTier'],
    }));
    assert.equal(decision.isRoutable, false, String(preferredTier));
    assert.equal(decision.selectedTier, undefined, String(preferredTier));
    assert.equal(decision.estimatedCostUnits, 0n, String(preferredTier));
    assert.equal(decision.executionTicketHash, undefined, String(preferredTier));
    assert.match(decision.rejectionReason ?? '', /preferred compute tier/i, String(preferredTier));
  }
});

test('known preferred tiers keep routing to the requested tier', () => {
  for (const preferredTier of ['nano', 'balanced', 'reasoning', 'deep-inference'] as const) {
    const decision = routeComputeRequest(request({ preferredTier }));
    assert.equal(decision.isRoutable, true, preferredTier);
    assert.equal(decision.selectedTier, preferredTier);
    assert.equal(decision.fallbackTriggered, false);
  }
});
