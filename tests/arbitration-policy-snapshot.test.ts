import test from 'node:test';
import assert from 'node:assert/strict';
const A = `0x${'11'.repeat(20)}` as const;
const B = `0x${'22'.repeat(20)}` as const;
const C = `0x${'33'.repeat(20)}` as const;
const D = `0x${'44'.repeat(20)}` as const;
import { createEscrowContract } from '../src/lib/autonomous-escrow-arbitration.js';
const make = () => ({
  buyer: A,
  provider: B,
  arbiters: [C],
  thresholdVotes: 1,
  escrowAmountWei: 100n,
  taskSpecHash: `0x${'ab'.repeat(32)}` as const,
  timestamp: 1000,
});
test('funding callback arguments cannot rewrite installed arbitration participants', () => {
  const params = make();
  const escrow = createEscrowContract(params, (checked) => {
    (checked as unknown as ReturnType<typeof make>).arbiters.splice(0, 1, D);
    return true;
  });
  assert.deepEqual(escrow.arbiters, [C]);
});
test('caller-owned arbiter arrays cannot change an installed escrow policy', () => {
  const params = make();
  const escrow = createEscrowContract(params, () => true);
  params.arbiters.push(D);
  assert.deepEqual(escrow.arbiters, [C]);
  assert.equal(escrow.thresholdVotes, 1);
});
test('fractional quorum thresholds are rejected and valid unanimous policy remains valid', () => {
  assert.throws(() =>
    createEscrowContract(
      { ...make(), arbiters: [C, D], thresholdVotes: 1.5 },
      () => true
    )
  );
  assert.equal(
    createEscrowContract(
      { ...make(), arbiters: [C, D], thresholdVotes: 2 },
      () => true
    ).thresholdVotes,
    2
  );
});
