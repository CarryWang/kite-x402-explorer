import { KITE_CHAINS } from '../types/kite.js';
import type { ServiceEndpoint, ServiceManifest } from '../types/service.js';
import type { X402AcceptOption } from '../types/x402.js';
import { usdToAtomicUnits } from './price-units.js';
import { DEFAULT_GUARD_POLICY } from './target-guard.js';

function routeKey(service: ServiceManifest, endpoint: ServiceEndpoint): string {
  return JSON.stringify([service.name, service.base_url, endpoint.method, endpoint.path]);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function priceMatches(priceUsd: unknown, acceptAmount: unknown, decimals: number): boolean {
  if (!isString(priceUsd) || !isString(acceptAmount)) return false;
  const price = usdToAtomicUnits(priceUsd, decimals);
  return price !== null && price !== '0' && price === acceptAmount;
}

/** Only bind the parser's selected option. Keep the original receipt time across retries. */
export function bindDemoOffer(
  accept: X402AcceptOption,
  source: 'server' | 'fallback',
  service: ServiceManifest,
  endpoint: ServiceEndpoint,
  receivedAtMs = Date.now(),
) {
  const terms = Object.freeze({
    ...accept,
    extra: accept.extra && Object.freeze({ ...accept.extra }),
  });
  return { accept: terms, source, route: routeKey(service, endpoint), receivedAtMs } as const;
}

export type DemoOffer = ReturnType<typeof bindDemoOffer>;

/** Check the current listing again immediately before using the offer. */
export function checkDemoOffer(
  offer: DemoOffer,
  service: ServiceManifest,
  endpoint: ServiceEndpoint,
  nowMs = Date.now(),
): { validBefore: number } | { error: string } {
  // A restored or tampered offer/list can be malformed; reject it instead of
  // crashing the caller with a TypeError while reading its fields.
  if (!offer || typeof offer !== 'object' || !offer.accept || typeof offer.accept !== 'object' ||
      typeof offer.route !== 'string' || !Array.isArray(service?.endpoints)) {
    return { error: 'The selected service or endpoint has changed.' };
  }
  const { accept, receivedAtMs } = offer;
  const matches = service.endpoints.filter(item => item.method === endpoint.method && item.path === endpoint.path);
  if (offer.route !== routeKey(service, endpoint) || matches.length !== 1) {
    return { error: 'The selected service or endpoint has changed.' };
  }
  const chain = KITE_CHAINS[service.network];
  if (!chain || chain.network !== service.network || accept.network !== service.network ||
      typeof accept.asset !== 'string' || accept.asset.toLowerCase() !== chain.assetAddress.toLowerCase()) {
    return { error: 'The network or asset does not match the selected service.' };
  }
  if (typeof accept.payTo !== 'string' || typeof service.pay_to !== 'string' ||
      accept.payTo.toLowerCase() !== service.pay_to.toLowerCase()) {
    return { error: 'The recipient does not match the selected service.' };
  }
  // Read each listing's price defensively: a malformed entry must reject the offer, not throw.
  if (!priceMatches(matches[0].price_usd, accept.amount, chain.assetDecimals) ||
      !priceMatches(endpoint.price_usd, accept.amount, chain.assetDecimals)) {
    return { error: 'The amount does not match the listed endpoint price.' };
  }

  // EIP-3009 uses an exclusive Unix timestamp in whole seconds. Round down.
  const timeout = accept.maxTimeoutSeconds;
  const validBefore = Math.floor(receivedAtMs / 1000) + timeout;
  if (!Number.isSafeInteger(receivedAtMs) || receivedAtMs < 0 || !Number.isSafeInteger(nowMs) ||
      !Number.isSafeInteger(timeout) || timeout < 1 || timeout > DEFAULT_GUARD_POLICY.maxTimeoutSeconds ||
      nowMs < receivedAtMs || nowMs >= validBefore * 1000) {
    return { error: 'The challenge has expired or its time window is invalid.' };
  }
  return { validBefore };
}
