import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStreamChannelSnippet } from '../src/lib/stream-channel-snippet.ts';
import { allocateStreamTicket, openStreamChannel } from '../src/lib/stream-channel-router.ts';
import type { ServiceManifest } from '../src/types/service.ts';

const service = (network: ServiceManifest['network']) => ({
  name: 'agent-stream', network, pay_to: '0x7ec512bAcF9F3a1EC024F9bC5AbFDA3836ADDEa9',
} as ServiceManifest);

/** Reads the two amounts from the example and runs them through the router it imports. */
function amounts(network: ServiceManifest['network']) {
  const code = buildStreamChannelSnippet(service(network), Number(network.split(':')[1]));
  const capacity = BigInt(/(\d+)n \/\/ 1\.0 /.exec(code)![1]);
  const chunk = BigInt(/const chunkCost = (\d+)n;/.exec(code)![1]);
  const { ticket } = allocateStreamTicket(
    openStreamChannel('c', '0x1111111111111111111111111111111111111111', '0x2222222222222222222222222222222222222222', capacity),
    chunk,
  );
  return { code, capacity, chunk, cumulative: BigInt(ticket.cumulativeWei) };
}

test('a mainnet example uses 6-decimal USDC.e units', () => {
  const { code, capacity, chunk, cumulative } = amounts('eip155:2366');
  assert.equal(capacity, 1_000_000n);
  assert.equal(chunk, 1_000n);
  assert.equal(cumulative, 1_000n);
  assert.match(code, /EIP-155: 2366/);
  assert.match(code, /USDC\.e base units \(6 decimals\)/);
});

test('a testnet example keeps 18-decimal pieUSD units', () => {
  const { code, capacity, chunk } = amounts('eip155:2368');
  assert.equal(capacity, 10n ** 18n);
  assert.equal(chunk, 10n ** 15n);
  assert.match(code, /pieUSD base units \(18 decimals\)/);
});
