import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateSwarmBountySplit, type AgentBudgetAllocation } from '../src/lib/swarm-budget-allocator.js';

const RECIPIENT = '0x1234567890123456789012345678901234567890' as const;

test('swarm split rejects unknown, missing, and non-string agent roles without throwing', () => {
  for (const agentRole of ['executor', 'Coordinator', '', ' coordinator', null, undefined, 42]) {
    let result: ReturnType<typeof calculateSwarmBountySplit>;
    assert.doesNotThrow(() => {
      result = calculateSwarmBountySplit(100n, [
        { agentRole, weightBps: 10000, assignedAddress: RECIPIENT } as unknown as AgentBudgetAllocation,
      ]);
    });
    assert.equal(result!.isValid, false, String(agentRole));
    assert.deepEqual(result!.shares, []);
    assert.match(result!.error ?? '', /agent role/i);
  }
});

test('swarm split accepts every documented agent role', () => {
  for (const agentRole of ['coordinator', 'researcher', 'auditor', 'synthesizer', 'sentinel'] as const) {
    const result = calculateSwarmBountySplit(100n, [
      { agentRole, weightBps: 10000, assignedAddress: RECIPIENT },
    ]);
    assert.equal(result.isValid, true, agentRole);
    assert.equal(result.shares[0].agentRole, agentRole);
  }
});
