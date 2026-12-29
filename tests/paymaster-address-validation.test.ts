import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createPaymasterPool,
  validateSponsorshipEligibility,
  executeSponsoredRelay,
  type RelayRequest,
} from '../src/lib/gasless-paymaster-relay.js';

const SPONSOR = '0x1111111111111111111111111111111111111111';
const AGENT = '0x2222222222222222222222222222222222222222';
const TOKEN = '0x3333333333333333333333333333333333333333';
const ZERO = '0x0000000000000000000000000000000000000000';
const MALFORMED_ADDRESSES = [
  ZERO,
  '0x1111',
  '0x' + 'g'.repeat(40),
  '0x' + '1'.repeat(39) + ' ',
  '1111111111111111111111111111111111111111',
];

function poolParams() {
  return {
    poolId: 'local',
    sponsor: SPONSOR,
    initialDepositWei: 1_000n,
    policy: { maxGasLimitPerTx: 100n, allowedTokens: [TOKEN], dailyAgentGasCapWei: 1_000n },
  };
}

const relayRequest = (): RelayRequest => ({
  agent: AGENT,
  token: TOKEN,
  amount: 1n,
  estimatedGas: 10n,
  nonce: 'once',
  signature: 'local-unverified',
});

test('pool creation rejects malformed sponsor, token, and agent allow lists', () => {
  for (const sponsor of MALFORMED_ADDRESSES) {
    assert.throws(
      () => createPaymasterPool({ ...poolParams(), sponsor }, () => true),
      /sponsor/i,
    );
  }
  for (const token of MALFORMED_ADDRESSES) {
    const params = poolParams();
    assert.throws(
      () => createPaymasterPool({ ...params, policy: { ...params.policy, allowedTokens: [token] } }, () => true),
      /allowedTokens/i,
    );
  }
  for (const field of ['whitelistedAgents', 'blacklistedAgents'] as const) {
    const params = poolParams();
    assert.throws(
      () => createPaymasterPool({
        ...params,
        policy: { ...params.policy, [field]: [MALFORMED_ADDRESSES[0]] },
      }, () => true),
      new RegExp(field, 'i'),
    );
  }
});

test('valid pool policies keep working with mixed-case addresses', () => {
  const params = poolParams();
  const pool = createPaymasterPool({
    ...params,
    sponsor: '0xAbCdEf0123456789aBcDeF0123456789AbCdEf01',
    policy: {
      ...params.policy,
      allowedTokens: ['0xAbCdEf0123456789aBcDeF0123456789AbCdEf01'],
      whitelistedAgents: [AGENT],
      blacklistedAgents: ['0x4444444444444444444444444444444444444444'],
    },
  }, () => true);
  assert.equal(pool.sponsor, '0xabcdef0123456789abcdef0123456789abcdef01');
  assert.deepEqual(pool.policy.allowedTokens, ['0xabcdef0123456789abcdef0123456789abcdef01']);
});

test('sponsorship rejects malformed agent and token addresses without spending pool funds', () => {
  const pool = createPaymasterPool(poolParams(), () => true);
  const request = relayRequest();
  for (const agent of MALFORMED_ADDRESSES) {
    const result = validateSponsorshipEligibility(pool, { ...request, agent }, 1n);
    assert.equal(result.eligible, false);
    assert.match(result.reason!, /agent/i);
  }
  for (const token of MALFORMED_ADDRESSES) {
    const result = validateSponsorshipEligibility(pool, { ...request, token }, 1n);
    assert.equal(result.eligible, false);
    assert.match(result.reason!, /token/i);
  }
  assert.throws(
    () => executeSponsoredRelay(pool, { ...request, agent: '0xnot-an-address' }, 1n, () => true),
    /agent/i,
  );
  assert.equal(pool.balanceWei, 1_000n);
  assert.equal(pool.spentWei, 0n);
  assert.equal(pool.consumedNonces.size, 0);
});
