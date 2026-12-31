import { KITE_CHAINS } from '../types/kite.js';
import type { ServiceEndpoint, ServiceManifest } from '../types/service.js';
import type { X402ChallengePayload } from '../types/x402.js';
import { usdToAtomicUnits } from './price-units.js';

/**
 * Finds the listed endpoint a demo request targets. `path` is the endpoint path
 * with or without its leading slash (Express strips it from the wildcard param).
 */
export function findDemoEndpoint(
  service: ServiceManifest,
  method: string,
  path: string
): ServiceEndpoint | undefined {
  const normalized = '/' + path.replace(/^\/+/, '');
  return service.endpoints.find(
    (endpoint) => endpoint.method === method.toUpperCase() && endpoint.path === normalized
  );
}

/**
 * The 402 challenge the local demo simulator issues for one endpoint. The amount
 * is the endpoint's listed `price_usd` in the settlement token's base units, so
 * the signed authorization and the logged proof agree with the directory listing.
 */
export function buildDemoChallenge(
  service: ServiceManifest,
  endpoint: ServiceEndpoint
): X402ChallengePayload {
  const chain = KITE_CHAINS[service.network];
  if (!chain || chain.network !== service.network) {
    throw new Error('Unsupported payment network: ' + service.network);
  }
  if (typeof service.pay_to !== 'string' || !/^0x[0-9a-fA-F]{40}$/.test(service.pay_to) ||
      /^0x0{40}$/i.test(service.pay_to)) {
    throw new Error('Demo challenge requires a valid nonzero pay-to address');
  }
  const amount = usdToAtomicUnits(endpoint.price_usd, chain.assetDecimals);
  if (amount === null) {
    throw new Error(`Price $${endpoint.price_usd} cannot be expressed in ${chain.assetSymbol} units`);
  }
  if (amount === '0') {
    throw new Error(`Price $${endpoint.price_usd} must be greater than zero for a payment challenge`);
  }
  return {
    x402Version: 2,
    accepts: [
      {
        scheme: 'exact',
        network: chain.network,
        asset: chain.assetAddress,
        amount,
        payTo: service.pay_to,
        maxTimeoutSeconds: 60,
        extra: { name: chain.eip712Domain.name, version: chain.eip712Domain.version },
      },
    ],
  };
}
