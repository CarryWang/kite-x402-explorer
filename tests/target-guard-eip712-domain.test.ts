import assert from 'node:assert/strict';
import test from 'node:test';
import { recoverTypedDataAddress } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { auditX402ChallengeTarget, assertSafeSigningTarget } from '../src/lib/target-guard.ts';
import { createSignedEIP3009Payload, EIP3009_TYPES } from '../src/lib/eip3009.ts';
import { KITE_CHAINS } from '../src/types/kite.ts';
import type { X402AcceptOption } from '../src/types/x402.ts';

const recipient = ('0x' + '22'.repeat(20)) as `0x${string}`;

function challenge(network: 'eip155:2368' | 'eip155:2366', extra?: unknown): X402AcceptOption {
  return {
    scheme: 'exact', network, asset: KITE_CHAINS[network].assetAddress, amount: '1000',
    payTo: recipient, maxTimeoutSeconds: 60, ...(extra === undefined ? {} : { extra }),
  } as X402AcceptOption;
}

test('a wrong EIP-712 name really produces an authorization the token would reject', async () => {
  // Same flow as the playground: the signer takes the domain from extra.
  const account = privateKeyToAccount(generatePrivateKey());
  const accept = challenge('eip155:2368', { name: 'USD Coin', version: '1' });
  const { payload } = await createSignedEIP3009Payload({
    fromAddress: account.address, payToAddress: accept.payTo, amountUnits: accept.amount,
    network: accept.network, assetAddress: accept.asset,
    tokenName: accept.extra?.name, tokenVersion: accept.extra?.version,
    signTypedDataFn: (params) => account.signTypedData(params),
  });
  const { r, s, v, ...message } = payload.authorization;
  const recovered = await recoverTypedDataAddress({
    domain: KITE_CHAINS['eip155:2368'].eip712Domain, // the token's real domain
    types: EIP3009_TYPES, primaryType: 'TransferWithAuthorization',
    message: { ...message, value: BigInt(message.value), validAfter: BigInt(message.validAfter), validBefore: BigInt(message.validBefore) },
    signature: { r, s, v: BigInt(v) },
  });
  assert.notEqual(recovered, account.address);
});

for (const [label, network, extra] of [
  ['a wrong testnet name', 'eip155:2368', { name: 'USD Coin', version: '1' }],
  ['a wrong testnet version', 'eip155:2368', { name: 'pieUSD', version: '2' }],
  ['the mainnet short name', 'eip155:2366', { name: 'USDC', version: '2' }],
  ['a non-string version', 'eip155:2366', { name: 'Bridged USDC (Kite AI)', version: 2 }],
  ['a non-object extra', 'eip155:2368', 'pieUSD'],
] as const) {
  test(`the audit rejects ${label}`, () => {
    const verdict = auditX402ChallengeTarget(challenge(network, extra));
    assert.equal(verdict.isSafe, false);
    const violation = verdict.violations.find((item) => item.code === 'TOKEN_DOMAIN_MISMATCH');
    assert.ok(violation);
    assert.equal(violation.severity, 'HIGH');
  });
}

test('signing is refused before the wallet is asked', () => {
  assert.throws(
    () => assertSafeSigningTarget(challenge('eip155:2368', { name: 'USD Coin', version: '1' }), recipient, 'eip155:2368', 'sandbox', 'server'),
    /EIP-712 domain .* name "USD Coin" \(expected "pieUSD"\)/,
  );
});

for (const [label, network, extra] of [
  ['the testnet domain', 'eip155:2368', { name: 'pieUSD', version: '1' }],
  ['the mainnet domain', 'eip155:2366', { name: 'Bridged USDC (Kite AI)', version: '2' }],
  ['an omitted extra', 'eip155:2368', undefined],
  ['an extra with only a name', 'eip155:2368', { name: 'pieUSD' }],
] as const) {
  test(`the audit accepts ${label}`, () => {
    const verdict = auditX402ChallengeTarget(challenge(network, extra));
    assert.equal(verdict.isSafe, true, JSON.stringify(verdict.violations));
  });
}
