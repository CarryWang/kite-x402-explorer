import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createEscrowContract,
  openEscrowDispute,
  type EscrowContract,
} from '../src/lib/autonomous-escrow-arbitration.js';

const buyer = `0x${'11'.repeat(20)}` as const;
const provider = `0x${'22'.repeat(20)}` as const;
const arbiter = `0x${'33'.repeat(20)}` as const;
const taskSpecHash = `0x${'ab'.repeat(32)}` as const;

function makeEscrow(overrides: Partial<Parameters<typeof createEscrowContract>[0]> = {}): EscrowContract {
  return createEscrowContract(
    {
      buyer,
      provider,
      arbiters: [arbiter],
      escrowAmountWei: 100n,
      taskSpecHash,
      timestamp: 1_000,
      ...overrides,
    },
    () => true
  );
}

test('rejects non-finite, negative, or unsafe escrow creation timestamps', () => {
  for (const timestamp of [Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5]) {
    assert.throws(() => makeEscrow({ timestamp }), /timestamp/i);
  }
  assert.throws(() => makeEscrow({ timestamp: Number.MAX_SAFE_INTEGER }), /deadline/i);
});

test('rejects invalid escrow timeouts that would corrupt the deadline', () => {
  for (const timeoutSeconds of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 1.5, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => makeEscrow({ timeoutSeconds }), /timeout/i);
  }
  assert.throws(
    () => makeEscrow({ timestamp: Number.MAX_SAFE_INTEGER - 500, timeoutSeconds: 1 }),
    /deadline/i
  );
});

test('accepts valid escrow timeouts and keeps the exact deadline', () => {
  const escrow = makeEscrow({ timestamp: 1_000, timeoutSeconds: 60 });
  assert.equal(escrow.timeoutDeadline, 61_000);
});

test('rejects invalid dispute timestamps', () => {
  const escrow = makeEscrow();
  for (const timestamp of [Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5]) {
    assert.throws(
      () =>
        openEscrowDispute(
          escrow,
          {
            initiator: buyer,
            disputeReason: 'provider failed to deliver',
            evidenceHash: taskSpecHash,
            timestamp,
          },
          () => true
        ),
      /timestamp/i
    );
  }
});
