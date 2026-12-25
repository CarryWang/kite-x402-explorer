import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createEscrowContract,
  openEscrowDispute,
  castArbitrationVote,
  type EscrowContract,
} from '../src/lib/autonomous-escrow-arbitration.js';

const buyer = `0x${'11'.repeat(20)}` as const;
const provider = `0x${'22'.repeat(20)}` as const;
const arbiter1 = `0x${'33'.repeat(20)}` as const;
const arbiter2 = `0x${'44'.repeat(20)}` as const;
const rogue = `0x${'99'.repeat(20)}` as const;
const taskSpecHash = `0x${'ab'.repeat(32)}` as const;
const evidenceHash = `0x${'cd'.repeat(32)}` as const;

function makeEscrow(overrides: Partial<Parameters<typeof createEscrowContract>[0]> = {}): EscrowContract {
  return createEscrowContract(
    {
      buyer,
      provider,
      arbiters: [arbiter1, arbiter2],
      thresholdVotes: 2,
      escrowAmountWei: 500n,
      taskSpecHash,
      timestamp: 1_000,
      ...overrides,
    },
    () => true,
  );
}

test('funding, initiator, and vote verifiers only accept literal true from synchronous callbacks', () => {
  const asyncTrue = (async () => true) as unknown as () => boolean;
  const nonBooleanTruthies = [
    asyncTrue,
    () => 1 as unknown as boolean,
    () => 'true' as unknown as boolean,
    () => ({ ok: true }) as unknown as boolean,
  ];

  for (const badVerifier of nonBooleanTruthies) {
    assert.throws(
      () =>
        createEscrowContract(
          {
            buyer,
            provider,
            arbiters: [arbiter1],
            escrowAmountWei: 100n,
            taskSpecHash,
            timestamp: 1_000,
          },
          badVerifier,
        ),
      /Verified escrow funding required/,
    );
  }

  const funded = makeEscrow();
  for (const badVerifier of nonBooleanTruthies) {
    assert.throws(
      () =>
        openEscrowDispute(
          funded,
          { initiator: buyer, disputeReason: 'bad deliverable', evidenceHash, timestamp: 2_000 },
          badVerifier,
        ),
      /Verified dispute initiator required/,
    );
  }

  const { escrow: disputed, dispute } = openEscrowDispute(
    funded,
    { initiator: buyer, disputeReason: 'bad deliverable', evidenceHash, timestamp: 2_000 },
    () => true,
  );
  for (const badVerifier of nonBooleanTruthies) {
    assert.throws(
      () => castArbitrationVote(disputed, dispute, arbiter1, 'refund_to_buyer', badVerifier),
      /Verified arbiter vote required/,
    );
    assert.equal(dispute.votes.size, 0);
  }
});

test('invalid thresholds, clocks, and duplicate votes reject before verification callbacks execute', () => {
  for (const badPatch of [
    { thresholdVotes: 0 },
    { thresholdVotes: 3 },
    { thresholdVotes: 1.5 },
    { timestamp: -1 },
    { timestamp: Number.NaN },
    { timeoutSeconds: 0 },
    { timestamp: Number.MAX_SAFE_INTEGER, timeoutSeconds: 1 },
  ]) {
    let fundingCalls = 0;
    assert.throws(() =>
      createEscrowContract(
        {
          buyer,
          provider,
          arbiters: [arbiter1, arbiter2],
          escrowAmountWei: 100n,
          taskSpecHash,
          timestamp: 1_000,
          ...badPatch,
        },
        () => {
          fundingCalls++;
          return true;
        },
      ),
    );
    assert.equal(fundingCalls, 0);
  }

  const funded = makeEscrow();
  for (const badTimestamp of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    let initiatorCalls = 0;
    assert.throws(() =>
      openEscrowDispute(
        funded,
        { initiator: buyer, disputeReason: 'stalled', evidenceHash, timestamp: badTimestamp },
        () => {
          initiatorCalls++;
          return true;
        },
      ),
    );
    assert.equal(initiatorCalls, 0);
  }

  const { escrow: disputed, dispute } = openEscrowDispute(
    funded,
    { initiator: buyer, disputeReason: 'stalled', evidenceHash, timestamp: 2_000 },
    () => true,
  );
  castArbitrationVote(disputed, dispute, arbiter1, 'refund_to_buyer', () => true);

  let duplicateVoteVerifyCalls = 0;
  assert.throws(
    () =>
      castArbitrationVote(disputed, dispute, arbiter1.toUpperCase() as `0x${string}`, 'refund_to_buyer', () => {
        duplicateVoteVerifyCalls++;
        return true;
      }),
    /Arbiter has already voted/,
  );
  assert.equal(duplicateVoteVerifyCalls, 0);
});

test('dispute and vote verifier callbacks receive defensive snapshots and cannot tamper with quorum or votes', () => {
  const funded = makeEscrow();
  const { escrow: disputed, dispute } = openEscrowDispute(
    funded,
    { initiator: buyer, disputeReason: 'incorrect result', evidenceHash, timestamp: 2_000 },
    (checkedEscrow) => {
      checkedEscrow.thresholdVotes = 1;
      checkedEscrow.arbiters.push(rogue);
      return true;
    },
  );
  funded.arbiters.push(rogue);
  assert.deepEqual(disputed.arbiters, [arbiter1, arbiter2]);
  assert.equal(disputed.thresholdVotes, 2);

  // Attempt to inject a second vote and lower thresholdVotes inside verifyVote
  const firstVote = castArbitrationVote(disputed, dispute, arbiter1, 'refund_to_buyer', (checkedEscrow, checkedDispute) => {
    checkedEscrow.thresholdVotes = 1;
    checkedDispute.votes.set(arbiter2, 'refund_to_buyer');
    checkedDispute.resolvedVerdict = 'refund_to_buyer';
    return true;
  });
  assert.equal(firstVote.resolution, undefined);
  assert.equal(dispute.resolvedVerdict, undefined);
  assert.equal(dispute.votes.size, 1);

  // Even if a rejected callback mutates the outer dispute directly, prior votes are restored
  assert.throws(
    () =>
      castArbitrationVote(disputed, dispute, arbiter2, 'refund_to_buyer', () => {
        dispute.votes.set(arbiter2, 'refund_to_buyer');
        dispute.resolvedVerdict = 'refund_to_buyer';
        return false;
      }),
    /Verified arbiter vote required/,
  );
  assert.equal(dispute.votes.size, 1);
  assert.equal(dispute.resolvedVerdict, undefined);

  // Valid second vote resolves quorum cleanly
  const secondVote = castArbitrationVote(disputed, dispute, arbiter2, 'refund_to_buyer', () => true);
  assert.equal(secondVote.resolution, 'refund_to_buyer');
  assert.equal(dispute.resolvedVerdict, 'refund_to_buyer');
});
