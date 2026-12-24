import assert from 'node:assert/strict';
import test from 'node:test';
import { proofPayerAddress } from '../src/components/playground/PlaygroundView.tsx';
import { proofRecordErrors } from '../src/lib/proof-schema.ts';

const signedPayer = `0x${'11'.repeat(20)}` as const;
const replacementSigner = `0x${'22'.repeat(20)}` as const;
const payTo = `0x${'33'.repeat(20)}` as const;
const tokenAddress = `0x${'44'.repeat(20)}` as const;
const nonce = `0x${'55'.repeat(32)}` as const;

test('proof payer follows the signed authorization after the active signer changes', () => {
  assert.equal(proofPayerAddress({ from: signedPayer }, replacementSigner), signedPayer);
  assert.equal(proofPayerAddress(undefined, replacementSigner), replacementSigner);
  assert.equal(proofPayerAddress({}, undefined), '0x0000000000000000000000000000000000000000');
});

test('the resolved payer keeps the saved EIP-3009 proof record consistent', () => {
  const proof = {
    id: 'prf_test',
    timestamp: new Date().toISOString(),
    serviceName: 'weather-forecast',
    serviceDisplayName: 'Weather Forecast',
    endpointPath: '/v1/forecast',
    httpMethod: 'GET',
    network: 'eip155:2368',
    tokenSymbol: 'pieUSD',
    tokenAddress,
    amountFormatted: '0.001 USD',
    amountRaw: '1000',
    payerAddress: proofPayerAddress({ from: signedPayer }, replacementSigner),
    payToAddress: payTo,
    status: 'simulated' as const,
    eip3009Details: {
      from: signedPayer,
      to: payTo,
      value: '1000',
      validAfter: 0,
      validBefore: 100,
      nonce,
    },
    responseStatus: 200,
  };
  assert.deepEqual(proofRecordErrors(proof), []);
  assert.notDeepEqual(proofRecordErrors({ ...proof, payerAddress: replacementSigner }), []);
});
