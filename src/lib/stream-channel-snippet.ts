import type { ServiceManifest } from '../types/service.js';
import { KITE_MAINNET, KITE_TESTNET } from '../types/kite.js';

/**
 * The "State Channel" example: a 1-token channel paying 0.001 token per chunk,
 * written in the base units of the service's network (pieUSD has 18 decimals,
 * USDC.e has 6).
 */
export function buildStreamChannelSnippet(service: ServiceManifest, chainId: number): string {
  const chain = chainId === KITE_TESTNET.chainId
    ? KITE_TESTNET
    : chainId === KITE_MAINNET.chainId
      ? KITE_MAINNET
      : null;
  // 无效或未知的 chainId 不能静默回落到主网，否则示例会使用错误的链与精度。
  if (!chain) {
    throw new Error(`Unsupported chain ID for stream channel snippet: ${chainId}`);
  }
  if (service.network !== chain.network) {
    throw new Error(
      `Stream channel snippet network ${service.network} does not match chain ID ${chainId}`
    );
  }
  const capacity = 10n ** BigInt(chain.assetDecimals);
  const chunkCost = capacity / 1000n;

  return `// Local prototype only: ./stream-channel-router is Explorer-local source, not an installable package or published Kite SDK.
// Kite Stream Channel Micropayment Ticket (EIP-155: ${chain.chainId})
// Amounts are ${chain.assetSymbol} base units (${chain.assetDecimals} decimals).
import { openStreamChannel, allocateStreamTicket } from './stream-channel-router';

// 1. Open off-chain micro-channel with recipient
const channel = openStreamChannel(
  "chan_${service.name.replace(/-/g, '_')}_01",
  "0xYourPayerAddressHere", // replace with the payer's own EVM address before running
  "${service.pay_to}",
  ${capacity}n // 1.0 ${chain.assetSymbol} capacity
);

// 2. Allocate micro-ticket per streaming chunk
const chunkCost = ${chunkCost}n; // 0.001 ${chain.assetSymbol}
const { channel: updatedChan, ticket } = allocateStreamTicket(channel, chunkCost);

console.log(\`Issued ticket nonce \${ticket.sequenceNonce}, cumulative: \${ticket.cumulativeWei} base units\`);
// Transmit the ticket for stream verification according to the service protocol.`;
}
