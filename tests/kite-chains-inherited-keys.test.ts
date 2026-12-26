import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze402Challenge } from '../src/lib/challenge-parser.js';
import { KITE_CHAINS, KITE_MAINNET, KITE_TESTNET } from '../src/types/kite.js';

test('KITE_CHAINS only exposes configured chains', () => {
  for (const key of ['toString', 'constructor', 'hasOwnProperty', '__proto__']) {
    assert.equal(KITE_CHAINS[key], undefined);
  }
  assert.equal(KITE_CHAINS['eip155:2366'], KITE_MAINNET);
  assert.equal(KITE_CHAINS['eip155:2368'], KITE_TESTNET);
  assert.equal(KITE_CHAINS.mainnet, KITE_MAINNET);
  assert.equal(KITE_CHAINS.testnet, KITE_TESTNET);
});


const encode = (payload: unknown) => Buffer.from(JSON.stringify(payload)).toString('base64');

test('inherited keys are not treated as Kite chains', () => {
  const addr = '0x' + '3'.repeat(40);
  const report = analyze402Challenge(encode({
    x402Version: 2,
    accepts: [{ scheme: 'exact', network: 'toString', asset: addr, amount: '1500000', payTo: addr }],
  }));
  assert.ok(report);
  assert.equal(report.isKiteNetwork, false);
  assert.equal(report.chainName, 'unknown');
  assert.equal(report.assetSymbol, 'TOKENS');
  assert.equal(report.formattedAmount, '1500000');
});
