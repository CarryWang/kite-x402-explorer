import assert from 'node:assert/strict';
import test from 'node:test';
import {
  routeComputeRequest,
  type ComputeRoutingRequest,
} from '../src/lib/compute-tier-router.js';

const validPayer = '0x1234567890123456789012345678901234567890' as const;
const baseRequest = (): ComputeRoutingRequest => ({
  requestId: 'req_payer_validation',
  payer: validPayer,
  promptTokens: 100,
  maxCompletionTokens: 10,
  maxBudgetUnits: 1_000_000_000_000_000n,
});

test('malformed payers are rejected instead of throwing during ticket hashing', () => {
  for (const payer of [
    null,
    undefined,
    42,
    {},
    '',
    'not-an-address',
    '0x1234',
    '0x0000000000000000000000000000000000000000',
  ]) {
    const decision = routeComputeRequest({ ...baseRequest(), payer: payer as unknown as `0x${string}` });
    assert.equal(decision.isRoutable, false, String(payer));
    assert.equal(decision.estimatedCostUnits, 0n);
    assert.equal(decision.executionTicketHash, undefined);
    assert.match(decision.rejectionReason ?? '', /payer/i);
  }
});

test('mixed-case non-zero payers still route and produce a deterministic ticket', () => {
  const payer = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01' as const;
  const decision = routeComputeRequest({ ...baseRequest(), payer, preferredTier: 'nano' });
  assert.equal(decision.isRoutable, true);
  assert.equal(decision.selectedTier, 'nano');
  assert.match(decision.executionTicketHash ?? '', /^0x[0-9a-f]{64}$/);
});
