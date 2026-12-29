import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateSwarmBountySplit } from '../src/lib/swarm-budget-allocator.js';

const allocation = {
  agentRole: 'coordinator' as const,
  weightBps: 10000,
  assignedAddress: '0x1234567890123456789012345678901234567890' as const,
};

test('swarm split rejects a non-bigint bounty amount without throwing', () => {
  for (const totalBountyUnits of [100, '100', null, undefined, NaN]) {
    let result: ReturnType<typeof calculateSwarmBountySplit>;
    assert.doesNotThrow(() => {
      result = calculateSwarmBountySplit(totalBountyUnits as unknown as bigint, [allocation]);
    });
    assert.equal(result!.isValid, false, String(totalBountyUnits));
    assert.deepEqual(result!.shares, []);
    assert.match(result!.error ?? '', /bigint/i);
  }
});

test('swarm split rejects malformed allocation lists and entries without throwing', () => {
  for (const allocations of [null, undefined, {}, [null], [undefined], ['agent'], [[]]]) {
    let result: ReturnType<typeof calculateSwarmBountySplit>;
    assert.doesNotThrow(() => {
      result = calculateSwarmBountySplit(100n, allocations as unknown as typeof allocation[]);
    });
    assert.equal(result!.isValid, false, JSON.stringify(allocations));
    assert.deepEqual(result!.shares, []);
    assert.match(result!.error ?? '', /allocation/i);
  }
});
