import assert from 'node:assert/strict';
import test from 'node:test';
import { kiteMainnetChain, kiteTestnetChain } from '../src/lib/chains.js';
import { KITE_MAINNET, KITE_TESTNET } from '../src/types/kite.js';

test('the Kite testnet chain is marked as a testnet for viem consumers', () => {
  // viem chain lists and filterChains({ testnet: true }) rely on this flag.
  assert.equal(kiteTestnetChain.testnet, true);
  assert.notEqual(kiteMainnetChain.testnet, true);
});

test('both Kite chains keep their configured chain id, RPC, explorer and native currency', () => {
  for (const [chain, config] of [
    [kiteMainnetChain, KITE_MAINNET],
    [kiteTestnetChain, KITE_TESTNET],
  ] as const) {
    assert.equal(chain.id, config.chainId);
    assert.deepEqual(chain.rpcUrls.default.http, [config.rpcUrl]);
    assert.equal(chain.blockExplorers?.default.url, config.explorerUrl);
    assert.equal(chain.nativeCurrency.decimals, 18);
  }
});
