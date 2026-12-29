/**
 * Formats integer token base units as an exact decimal amount, e.g.
 * ("1000000000000000", 18, "pieUSD") -> "0.001 pieUSD". Integer math only, no
 * rounding, trailing zeros removed. Returns null for anything that is not a
 * non-negative integer string or for decimals outside the ERC-20 uint8 range.
 */
export function formatTokenUnits(raw: string, decimals: number, symbol: string): string | null {
  if (!/^\d+$/.test(raw) || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) return null;
  const digits = raw.replace(/^0+(?=\d)/, '').padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals);
  const fraction = digits.slice(digits.length - decimals).replace(/0+$/, '');
  return `${whole}${fraction ? `.${fraction}` : ''} ${symbol}`;
}

interface TokenChain {
  assetSymbol: string;
  assetAddress: string;
  assetDecimals: number;
}

/**
 * The token fields of a payment proof record for a challenge amount in base
 * units: amountRaw stays in base units, amountFormatted is the exact decimal
 * amount people read in the proof log and the receipt.
 */
export function proofTokenFields(amountRaw: string, chain: TokenChain) {
  return {
    tokenSymbol: chain.assetSymbol,
    tokenAddress: chain.assetAddress,
    amountFormatted: formatTokenUnits(amountRaw, chain.assetDecimals, chain.assetSymbol) ?? `${amountRaw} base units`,
    amountRaw,
  };
}
