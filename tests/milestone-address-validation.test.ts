import assert from 'node:assert/strict';
import test from 'node:test';
import { createMilestoneTask } from '../src/lib/task-milestone-escrow.ts';

const CLIENT = '0x1111111111111111111111111111111111111111' as const;
const WORKER = '0x2222222222222222222222222222222222222222' as const;
const ZERO = '0x0000000000000000000000000000000000000000' as const;
const config = () => [{ milestoneId: 'one', title: 'One', percentageBps: 10000 }];

test('createMilestoneTask preserves valid mixed-case escrow addresses', () => {
  const client = '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01' as const;
  const vault = createMilestoneTask('task', client, WORKER, 100n, config());
  assert.equal(vault.client, client);
  assert.equal(vault.agentWorker, WORKER);
});

test('createMilestoneTask rejects malformed or zero escrow addresses', () => {
  const invalidAddresses = [
    '',
    'not-an-address',
    '0x1234',
    '0x' + 'g'.repeat(40),
    '0x' + '1'.repeat(39),
    '0x' + '1'.repeat(41),
    ZERO,
    ZERO.toUpperCase(),
    null,
  ];
  for (const invalid of invalidAddresses) {
    assert.throws(
      () => createMilestoneTask('task', invalid as unknown as `0x${string}`, WORKER, 100n, config()),
      /Invalid client address/i,
      `client ${String(invalid)}`,
    );
    assert.throws(
      () => createMilestoneTask('task', CLIENT, invalid as unknown as `0x${string}`, 100n, config()),
      /Invalid agent worker address/i,
      `agentWorker ${String(invalid)}`,
    );
  }
});
