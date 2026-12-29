import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze402Challenge } from '../src/lib/challenge-parser.js';
import { buildDemoChallenge } from '../src/lib/demo-challenge.js';
import { INITIAL_SERVICES } from '../src/services/sample-services.js';
import { KITE_MAINNET, KITE_TESTNET } from '../src/types/kite.js';

const payTo = '0x2222222222222222222222222222222222222222' as const;
const foreignAsset = '0x3333333333333333333333333333333333333333' as const;

const encodeHeader = (payload: unknown): string =>
  Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64');

const kiteAccept = (chain: typeof KITE_MAINNET | typeof KITE_TESTNET, amount: string) => ({
  scheme: 'exact' as const,
  network: chain.network,
  asset: chain.assetAddress,
  amount,
  payTo,
  maxTimeoutSeconds: 60,
});

const foreignAccept = {
  scheme: 'exact' as const,
  network: 'eip155:8453',
  asset: foreignAsset,
  amount: '1500000',
  payTo,
  maxTimeoutSeconds: 60,
};

/** Captures console.error so the decoder's failure log stays out of passing test output. */
function captureConsoleError<T>(run: () => T): { result: T; calls: unknown[][] } {
  const original = console.error;
  const calls: unknown[][] = [];
  console.error = (...args: unknown[]) => { calls.push(args); };
  try {
    return { result: run(), calls };
  } finally {
    console.error = original;
  }
}

test('challenge parser reports a Kite mainnet challenge in USDC.e', () => {
  const report = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [kiteAccept(KITE_MAINNET, '1500000')] }));

  assert.ok(report, 'a well-formed challenge produces a report');
  assert.equal(report!.valid, true);
  assert.equal(report!.version, 2);
  assert.equal(report!.isKiteNetwork, true);
  assert.equal(report!.chainName, 'mainnet');
  assert.equal(report!.assetSymbol, 'USDC.e');
  assert.equal(report!.formattedAmount, '1.5000 USDC.e');
});

test('challenge parser reports a Kite testnet challenge in pieUSD', () => {
  const report = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [kiteAccept(KITE_TESTNET, '2500000000000000000')] }));

  assert.ok(report);
  assert.equal(report!.isKiteNetwork, true);
  assert.equal(report!.chainName, 'testnet');
  assert.equal(report!.assetSymbol, 'pieUSD');
  assert.equal(report!.formattedAmount, '2.5000 pieUSD');
});

test('challenge parser resolves the configured Kite network aliases', () => {
  const viaMainnetAlias = analyze402Challenge(encodeHeader({
    x402Version: 2, accepts: [{ ...kiteAccept(KITE_MAINNET, '1500000'), network: 'mainnet' }],
  }));
  const viaTestnetAlias = analyze402Challenge(encodeHeader({
    x402Version: 2, accepts: [{ ...kiteAccept(KITE_TESTNET, '2500000000000000000'), network: 'testnet' }],
  }));

  assert.equal(viaMainnetAlias?.chainName, 'mainnet');
  assert.equal(viaTestnetAlias?.chainName, 'testnet');
});

test('challenge parser reports an unsupported first offer even with a valid alternative', () => {
  const report = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [foreignAccept, kiteAccept(KITE_MAINNET, '1500000')] }));

  assert.ok(report);
  assert.deepEqual(report!.selectedAccept, foreignAccept);
  assert.equal(report.valid, false);
  assert.equal(report!.isKiteNetwork, false);
});

test('challenge parser leaves a foreign network amount in base units', () => {
  const report = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [foreignAccept] }));

  assert.ok(report);
  assert.equal(report!.chainName, 'unknown');
  assert.equal(report!.assetSymbol, 'TOKENS');
  assert.equal(report!.formattedAmount, '1500000');
});

test('challenge parser requires an explicit version 2', () => {
  for (const x402Version of [undefined, 0, 1, 2.1, 3]) {
    const report = analyze402Challenge(encodeHeader({ x402Version, accepts: [kiteAccept(KITE_MAINNET, '1')] }));
    assert.equal(report?.valid, false);
    assert.equal(report?.version, x402Version);
    assert.match(report!.error!, /version/i);
  }
});

test('challenge parser returns null without an acceptable payment option', () => {
  assert.equal(analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [] })), null);
  assert.equal(analyze402Challenge(encodeHeader({ x402Version: 2 })), null);
});

test('challenge parser returns null for malformed accept options', () => {
  // A truthy non-array accepts value has no indexed option to read.
  assert.equal(analyze402Challenge(encodeHeader({
    x402Version: 2, accepts: { 0: kiteAccept(KITE_MAINNET, '1500000'), length: 1 },
  })), null);
  assert.equal(analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [null] })), null);
  assert.equal(analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [kiteAccept(KITE_MAINNET, '1'), null] })), null);
  assert.equal(analyze402Challenge(encodeHeader({ x402Version: 2, accepts: ['exact'] })), null);
  assert.equal(analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [42] })), null);
  assert.equal(analyze402Challenge(encodeHeader({
    x402Version: 2, accepts: [{ ...kiteAccept(KITE_MAINNET, '1500000'), network: 2366 }],
  })), null);
  assert.equal(analyze402Challenge(encodeHeader({
    x402Version: 2, accepts: [{ ...kiteAccept(KITE_MAINNET, '1500000'), amount: 1500000 }],
  })), null);
});

test('challenge parser returns null for a header it cannot decode', () => {
  const { result, calls } = captureConsoleError(() => analyze402Challenge('!!!not base64!!!'));

  assert.equal(result, null);
  assert.equal(calls.length, 1, 'the decode failure is reported exactly once');
});

test('challenge parser keeps a non-integer amount visible instead of inventing a price', () => {
  const report = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [{ ...kiteAccept(KITE_MAINNET, '1.5') }] }));

  assert.ok(report);
  assert.equal(report!.isKiteNetwork, true);
  assert.equal(report!.formattedAmount, '1.5 units');
});

test('challenge parser does not format non-canonical amounts as Kite prices', () => {
  for (const amount of ['-1500000', '-500000', '+1500000', '0x10', ' 1500000 ', '001500000']) {
    const report = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [kiteAccept(KITE_MAINNET, amount)] }));

    assert.ok(report, amount);
    assert.equal(report!.isKiteNetwork, true, amount);
    assert.equal(report!.formattedAmount, `${amount} units`, amount);
  }
});

test('challenge parser shows 18-decimal dust at the four-decimal display floor', () => {
  const dust = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [kiteAccept(KITE_TESTNET, '1')] }));
  const zero = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [kiteAccept(KITE_MAINNET, '0')] }));

  // Both render as 0.0000: the report displays four decimals, so a nonzero but tiny
  // pieUSD amount is indistinguishable from zero in the formatted string. Callers that
  // need to reject dust must inspect selectedAccept.amount, not the formatted text.
  assert.equal(dust?.formattedAmount, '0.0000 pieUSD');
  assert.equal(dust?.selectedAccept.amount, '1');
  assert.equal(zero?.formattedAmount, '0.0000 USDC.e');
});

test('challenge parser keeps large base-unit amounts exact', () => {
  const report = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [kiteAccept(KITE_MAINNET, '1234567890123')] }));

  assert.equal(report?.formattedAmount, '1234567.8901 USDC.e');
});

test('challenge parser preserves the original offer when rejecting a zero recipient', () => {
  const unvetted = { ...kiteAccept(KITE_MAINNET, '1500000'), payTo: '0x0000000000000000000000000000000000000000' as const };
  const report = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [unvetted] }));

  assert.deepEqual(report?.selectedAccept, unvetted);
  assert.equal(report?.valid, false);
  assert.match(report!.error!, /payTo/);
});

test('both Kite demo challenges validate and preserve the selected terms', () => {
  for (const chain of [KITE_MAINNET, KITE_TESTNET]) {
    const service = { ...INITIAL_SERVICES[0], network: chain.network, pay_to: payTo };
    const fixture = buildDemoChallenge(service, { ...service.endpoints[0], price_usd: '0.01' });
    const result = analyze402Challenge(encodeHeader(fixture));
    assert.ok(result?.valid);
    assert.deepEqual(result.selectedAccept, fixture.accepts[0]);
    assert.equal(result.error, undefined);
  }
});

test('invalid or unsupported first offers cannot be replaced by a later offer', () => {
  const good = kiteAccept(KITE_MAINNET, '1');
  const invalid: Array<[string, unknown[]]> = [
    ['scheme', [undefined, 'EXACT', 'upto', 1, { toString: false }]],
    ['network', ['mainnet', 'testnet', 'eip155:1', 'constructor', '__proto__', 'toString', '']],
    ['asset', ['', foreignAsset, KITE_TESTNET.assetAddress, '0x1234']],
    ['amount', ['', '0', '01', '1.2', '-1', '+1', ' 1', '1e3', '0x10', (2n ** 256n).toString(), '9'.repeat(2048)]],
    ['payTo', ['', '0x1234', '0x' + '0'.repeat(40), '0x' + 'z'.repeat(40)]],
    ['maxTimeoutSeconds', [undefined, null, 0, -1, 1.5, '60', 3601, Number.MAX_SAFE_INTEGER + 1]],
    ['extra', [null, [], 'domain', { name: 'another token' }, { version: 2 }]],
  ];
  for (const [field, values] of invalid) {
    for (const value of values) {
      const first = { ...good, [field]: value };
      const result = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [first, good] }));
      assert.equal(result?.valid, false, field);
      assert.match(result!.error!, new RegExp(field, 'i'));
      assert.deepEqual(result!.selectedAccept, JSON.parse(JSON.stringify(first)));
      if (field === 'asset') assert.equal(result!.assetSymbol, 'TOKENS');
    }
  }
});

test('accepts positive uint256 endpoints and timeout bounds without coercion', () => {
  for (const [amount, maxTimeoutSeconds] of [['1', 1], [(2n ** 256n - 1n).toString(), 3600]] as const) {
    const accept = {
      ...kiteAccept(KITE_MAINNET, amount),
      asset: KITE_MAINNET.assetAddress.toLowerCase(), maxTimeoutSeconds,
    };
    const result = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [accept, foreignAccept] }));
    assert.equal(result?.valid, true);
    assert.equal(result?.selectedAccept.amount, amount);
  }
});
