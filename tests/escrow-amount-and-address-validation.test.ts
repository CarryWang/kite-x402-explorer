import assert from 'node:assert/strict';
import test from 'node:test';
import { createEscrowContract, openEscrowDispute, castArbitrationVote } from '../src/lib/autonomous-escrow-arbitration.js';

const buyer = `0x${'11'.repeat(20)}` as const;
const provider = `0x${'22'.repeat(20)}` as const;
const arbiter = `0x${'33'.repeat(20)}` as const;
const taskSpecHash = `0x${'ab'.repeat(32)}` as const;

test('createEscrowContract rejects non-bigint escrow amounts before funding verification', () => {
  for (const escrowAmountWei of [10, '100', null, undefined, {}, true]) {
    let verified = false;
    assert.throws(
      () =>
        createEscrowContract(
          {
            buyer,
            provider,
            arbiters: [arbiter],
            escrowAmountWei: escrowAmountWei as unknown as bigint,
            taskSpecHash,
          },
          () => {
            verified = true;
            return true;
          },
        ),
      /positive bigint/i,
    );
    assert.equal(verified, false);
  }
  assert.throws(
    () =>
      createEscrowContract(
        { buyer, provider, arbiters: [arbiter], escrowAmountWei: 0n, taskSpecHash },
        () => true,
      ),
    /positive bigint/i,
  );
});

test('createEscrowContract accepts valid mixed-case addresses that are not EIP-55 checksummed', () => {
  const mixedBuyer = '0x5AAeb6053F3E94C9b9A09f33669435E7Ef1BeAed' as const;
  const mixedProvider = '0xAbCdEf0123456789aBCdef0123456789AbCdEf01' as const;
  const escrow = createEscrowContract(
    {
      buyer: mixedBuyer,
      provider: mixedProvider,
      arbiters: [arbiter],
      escrowAmountWei: 100n,
      taskSpecHash,
      timestamp: 1_000,
    },
    () => true,
  );
  assert.equal(escrow.buyer, mixedBuyer);
  assert.equal(escrow.provider, mixedProvider);

  const { escrow: disputed, dispute } = openEscrowDispute(
    escrow,
    { initiator: mixedBuyer, disputeReason: 'provider failed', evidenceHash: taskSpecHash, timestamp: 2_000 },
    () => true,
  );
  const vote = castArbitrationVote(disputed, dispute, arbiter, 'refund_to_buyer', () => true);
  assert.equal(vote.resolution, 'refund_to_buyer');
});
