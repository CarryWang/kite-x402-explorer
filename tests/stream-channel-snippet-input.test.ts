import test from 'node:test';
import assert from 'node:assert/strict';
import { buildStreamChannelSnippet } from '../src/lib/stream-channel-snippet.ts';
import type { ServiceManifest } from '../src/types/service.ts';

const service = (network: ServiceManifest['network']) => ({
  name: 'agent-stream', network, pay_to: '0x7ec512bAcF9F3a1EC024F9bC5AbFDA3836ADDEa9',
} as ServiceManifest);

test('stream channel snippets reject unknown or invalid chain IDs instead of falling back to mainnet', () => {
  for (const chainId of [0, -1, 1, 2366.5, 2367, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(() => buildStreamChannelSnippet(service('eip155:2366'), chainId), /chain ID/i, String(chainId));
  }
});

test('stream channel snippets reject a service network that disagrees with the chain ID', () => {
  assert.throws(() => buildStreamChannelSnippet(service('eip155:2368'), 2366), /network/i);
  assert.throws(() => buildStreamChannelSnippet(service('eip155:2366'), 2368), /network/i);
});
