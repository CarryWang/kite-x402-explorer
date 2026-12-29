import { isAddress, maxUint256, zeroAddress } from 'viem';
import { KITE_CHAINS, type KiteChainConfig } from '../types/kite.js';
import type { X402AcceptOption } from '../types/x402.js';
import { DEFAULT_GUARD_POLICY } from './target-guard.js';
import {
  decodePaymentRequiredHeader, formatTokenAmount, type DecodedAccept, type DecodedChallenge,
} from './x402-decoder.js';

export type ParsedChallengeReport = {
  isKiteNetwork: boolean;
  chainName: KiteChainConfig['name'] | 'unknown';
  formattedAmount: string;
  assetSymbol: string;
} & (
  | { valid: true; version: 2; selectedAccept: X402AcceptOption; error?: undefined }
  | { valid: false; version: number | undefined; selectedAccept: DecodedAccept; error: string }
);

function matchesDomain(extra: unknown, domain: KiteChainConfig['eip712Domain']): extra is X402AcceptOption['extra'] {
  if (extra === undefined) return true;
  return typeof extra === 'object' && extra !== null && !Array.isArray(extra) &&
    (!('name' in extra) || extra.name === domain.name) &&
    (!('version' in extra) || extra.version === domain.version);
}

/** Inspect the first advertised offer. Never silently switch terms before signing. */
export function analyzeChallengePayload(payload: DecodedChallenge | null): ParsedChallengeReport | null {
  const offer = payload?.accepts[0];
  if (!payload || !offer) return null;

  const { scheme, network, asset, amount, payTo, maxTimeoutSeconds, extra } = offer;
  const chain = KITE_CHAINS[network];
  const knownAsset = chain && isAddress(asset, { strict: false }) &&
    asset.toLowerCase() === chain.assetAddress.toLowerCase();
  // Bound decimal input before any BigInt conversion, including display formatting.
  const inRange = /^(0|[1-9][0-9]{0,77})$/.test(amount) && BigInt(amount) <= maxUint256;
  const details = {
    isKiteNetwork: Boolean(chain),
    chainName: chain?.name ?? 'unknown',
    assetSymbol: knownAsset ? chain.assetSymbol : 'TOKENS',
    formattedAmount: !knownAsset ? amount : inRange
      ? `${formatTokenAmount(amount, chain.assetDecimals)} ${chain.assetSymbol}`
      : `${amount} units`,
  };
  const reject = (error: string): ParsedChallengeReport => ({
    ...details, valid: false, version: payload.x402Version, selectedAccept: offer, error,
  });

  if (payload.x402Version !== 2) return reject('Expected x402 version 2.');
  if (scheme !== 'exact') return reject('Unsupported payment scheme.');
  if (!chain || network !== chain.network) return reject('Unsupported Kite network.');
  if (!knownAsset) return reject('Asset does not match the Kite network.');
  if (!inRange || amount === '0') return reject('Expected a positive uint256 amount in base units.');
  if (!isAddress(payTo) || payTo === zeroAddress) return reject('Invalid payTo address.');
  if (typeof maxTimeoutSeconds !== 'number' || !Number.isSafeInteger(maxTimeoutSeconds) ||
      maxTimeoutSeconds < 1 || maxTimeoutSeconds > DEFAULT_GUARD_POLICY.maxTimeoutSeconds) {
    return reject('Invalid maxTimeoutSeconds.');
  }
  if (!matchesDomain(extra, chain.eip712Domain)) return reject('Invalid token domain in extra.');

  return {
    ...details, valid: true, version: 2,
    selectedAccept: { scheme, network, asset, amount, payTo, maxTimeoutSeconds, ...(extra && { extra }) },
  };
}

export function analyze402Challenge(headerValue: string): ParsedChallengeReport | null {
  return analyzeChallengePayload(decodePaymentRequiredHeader(headerValue));
}
