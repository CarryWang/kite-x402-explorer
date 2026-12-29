import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateSwarmBountySplit } from '../src/lib/swarm-budget-allocator.js';

const VALID = '0x1234567890123456789012345678901234567890' as const;
const ZERO = '0x0000000000000000000000000000000000000000' as const;

test('swarm split rejects malformed or zero recipient addresses without throwing', () => {
  for (const assignedAddress of [
    '',
    'not-an-address',
    '0x1234',
    '0x' + 'g'.repeat(40),
    '0x' + '1'.repeat(39),
    '0x' + '1'.repeat(41),
    ZERO,
    ZERO.toUpperCase(),
  ]) {
    let result: ReturnType<typeof calculateSwarmBountySplit>;
    assert.doesNotThrow(() => {
      result = calculateSwarmBountySplit(100n, [
        { agentRole: 'coordinator', weightBps: 6000, assignedAddress: VALID },
        { agentRole: 'auditor', weightBps: 4000, assignedAddress },
      ]);
    });
    assert.equal(result!.isValid, false, assignedAddress);
    assert.deepEqual(result!.shares, []);
    assert.match(result!.error ?? '', /recipient address/i);
  }
});

test('swarm split accepts valid mixed-case recipient addresses', () => {
  const mixedCase = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01';
  const result = calculateSwarmBountySplit(101n, [
    { agentRole: 'coordinator', weightBps: 5000, assignedAddress: mixedCase },
    { agentRole: 'auditor', weightBps: 5000, assignedAddress: VALID },
  ]);
  assert.equal(result.isValid, true);
  assert.deepEqual(result.shares.map((share) => share.recipient), [mixedCase, VALID]);
  assert.equal(result.totalDustRefundUnits, 1n);
});
