import assert from 'node:assert/strict';
import test from 'node:test';
import {
  routeComputeRequest,
  type ComputeRoutingRequest,
} from '../src/lib/compute-tier-router.ts';

const PAYER = '0x1234567890123456789012345678901234567890' as const;

function request(overrides: Partial<ComputeRoutingRequest> = {}): ComputeRoutingRequest {
  return {
    requestId: 'req_network',
    payer: PAYER,
    promptTokens: 100,
    maxCompletionTokens: 10,
    maxBudgetUnits: 1_000_000_000_000_000n,
    ...overrides,
  };
}

test('testnet and omitted network keep the existing 18-decimal routing table', () => {
  for (const network of [undefined, 'eip155:2368'] as const) {
    const decision = routeComputeRequest(request({ network }));
    assert.equal(decision.isRoutable, true);
    assert.equal(decision.selectedTier, 'balanced');
    assert.match(decision.executionTicketHash ?? '', /^0x[0-9a-f]{64}$/);
  }
});

test('unsupported networks are rejected instead of borrowing testnet pricing', () => {
  const networks = ['eip155:2366', 'eip155:1', 'kite-mainnet', '', null];
  for (const network of networks) {
    const decision = routeComputeRequest(request({ network: network as unknown as ComputeRoutingRequest['network'] }));
    assert.equal(decision.isRoutable, false, String(network));
    assert.equal(decision.estimatedCostUnits, 0n, String(network));
    assert.equal(decision.executionTicketHash, undefined, String(network));
    assert.match(decision.rejectionReason ?? '', network === 'eip155:2366' ? /six-decimal tier table/ : /unsupported compute pricing network/i);
  }
});
