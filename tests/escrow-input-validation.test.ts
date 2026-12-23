import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createEscrowContract,
  openEscrowDispute,
  castArbitrationVote,
  type EscrowContract,
  type VoteVerdict,
} from '../src/lib/autonomous-escrow-arbitration.js';

const buyer = `0x${'11'.repeat(20)}` as const;
const provider = `0x${'22'.repeat(20)}` as const;
const arbiter = `0x${'33'.repeat(20)}` as const;
const taskSpecHash = `0x${'ab'.repeat(32)}` as const;
const evidenceHash = `0x${'cd'.repeat(32)}` as const;

function makeEscrow(): EscrowContract {
  return createEscrowContract(
    {
      buyer,
      provider,
      arbiters: [arbiter],
      thresholdVotes: 1,
      escrowAmountWei: 100n,
      taskSpecHash,
      timestamp: 1_000,
    },
    () => true,
  );
}

test('createEscrowContract rejects malformed task specification hashes before funding verification', () => {
  for (const hash of ['0x1234', `0x${'zz'.repeat(32)}`, '', null, 42]) {
    let verified = false;
    assert.throws(
      () =>
        createEscrowContract(
          {
            buyer,
            provider,
            arbiters: [arbiter],
            escrowAmountWei: 100n,
            taskSpecHash: hash as unknown as `0x${string}`,
          },
          () => {
            verified = true;
            return true;
          },
        ),
      /task spec hash/i,
    );
    assert.equal(verified, false);
  }
});

test('openEscrowDispute rejects empty reasons and malformed evidence hashes before verifying the initiator', () => {
  const escrow = makeEscrow();
  const cases = [
    { disputeReason: '   ', evidenceHash },
    { disputeReason: 'provider failed', evidenceHash: '0xdeadbeef' },
    { disputeReason: 'provider failed', evidenceHash: undefined as unknown as `0x${string}` },
  ];
  for (const invalid of cases) {
    let verified = false;
    assert.throws(
      () =>
        openEscrowDispute(
          escrow,
          { initiator: buyer, ...invalid, timestamp: 2_000 },
          () => {
            verified = true;
            return true;
          },
        ),
      /dispute reason|evidence hash/i,
    );
    assert.equal(verified, false);
  }
});

test('castArbitrationVote rejects unknown verdicts without consuming the arbiter vote', () => {
  const escrow = makeEscrow();
  const { escrow: disputed, dispute } = openEscrowDispute(
    escrow,
    { initiator: buyer, disputeReason: 'provider failed', evidenceHash, timestamp: 2_000 },
    () => true,
  );

  let verified = 0;
  assert.throws(
    () =>
      castArbitrationVote(
        disputed,
        dispute,
        arbiter,
        'invalid_verdict' as VoteVerdict,
        () => {
          verified++;
          return true;
        },
      ),
    /invalid arbitration verdict/i,
  );
  assert.equal(verified, 0);
  assert.equal(dispute.votes.size, 0);

  const valid = castArbitrationVote(disputed, dispute, arbiter, 'release_to_provider', () => true);
  assert.equal(valid.resolution, 'release_to_provider');
  assert.equal(dispute.votes.get(arbiter), 'release_to_provider');
});
