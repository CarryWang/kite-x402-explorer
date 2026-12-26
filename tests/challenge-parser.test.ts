import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze402Challenge } from '../src/lib/challenge-parser.js';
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

test('challenge parser selects the first acceptable option and ignores later ones', () => {
  const report = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [foreignAccept, kiteAccept(KITE_MAINNET, '1500000')] }));

  assert.ok(report);
  assert.deepEqual(report!.selectedAccept, foreignAccept);
  assert.equal(report!.isKiteNetwork, false);
});

test('challenge parser leaves a foreign network amount in base units', () => {
  const report = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [foreignAccept] }));

  assert.ok(report);
  assert.equal(report!.chainName, 'unknown');
  assert.equal(report!.assetSymbol, 'TOKENS');
  assert.equal(report!.formattedAmount, '1500000');
});

test('challenge parser defaults the reported protocol version to 2', () => {
  const withoutVersion = analyze402Challenge(encodeHeader({ accepts: [kiteAccept(KITE_MAINNET, '1500000')] }));
  const zeroVersion = analyze402Challenge(encodeHeader({ x402Version: 0, accepts: [kiteAccept(KITE_MAINNET, '1500000')] }));
  const firstVersion = analyze402Challenge(encodeHeader({ x402Version: 1, accepts: [kiteAccept(KITE_MAINNET, '1500000')] }));

  assert.equal(withoutVersion?.version, 2);
  assert.equal(zeroVersion?.version, 2);
  assert.equal(firstVersion?.version, 1);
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

test('challenge parser reports the offer verbatim and leaves payment validation to the guard', () => {
  const unvetted = { ...kiteAccept(KITE_MAINNET, '1500000'), payTo: '0x0000000000000000000000000000000000000000' as const };
  const report = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [unvetted] }));

  // The parser describes an offer; auditX402ChallengeTarget/assertSafeSigningTarget decide
  // whether the recipient, asset, or amount may be paid.
  assert.deepEqual(report?.selectedAccept, unvetted);
  assert.equal(report?.valid, true);
});

test('challenge parser does not format negative, hexadecimal or empty amounts as a price', () => {
  // BigInt() accepts these forms, but none of them is a base-unit integer, and
  // formatting them produced a misleading "0.0000 <symbol>" price.
  for (const amount of ['-100', '0x10', '']) {
    const report = analyze402Challenge(encodeHeader({ x402Version: 2, accepts: [kiteAccept(KITE_TESTNET, amount)] }));

    assert.ok(report, `"${amount}" still yields a report`);
    assert.equal(report!.formattedAmount, `${amount} units`);
    assert.equal(report!.assetSymbol, 'pieUSD');
  }
});
