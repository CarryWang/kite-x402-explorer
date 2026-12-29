// These fields are safe for diagnostics. Signing requires the shared challenge parser.
export interface DecodedAccept {
  network: string;
  amount: string;
  asset: string;
  payTo: string;
  scheme?: unknown;
  maxTimeoutSeconds?: unknown;
  extra?: unknown;
}

export interface DecodedChallenge {
  x402Version?: number;
  accepts: DecodedAccept[];
}

/**
 * Decodes base64 into UTF-8 text. atob() alone returns one character per
 * byte, which garbles any non-ASCII text, so the bytes go through TextDecoder.
 * Invalid UTF-8 throws instead of being replaced silently.
 */
function base64ToUtf8(value: string): string {
  const binary = atob(value.trim());
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAcceptOption(value: unknown): value is DecodedAccept {
  return isPlainObject(value) &&
    typeof value.network === 'string' && typeof value.amount === 'string' &&
    typeof value.asset === 'string' && typeof value.payTo === 'string';
}

function isDecodedChallenge(payload: unknown): payload is DecodedChallenge {
  return isPlainObject(payload) &&
    (payload.x402Version === undefined || Number.isFinite(payload.x402Version)) &&
    Array.isArray(payload.accepts) && payload.accepts.length > 0 && payload.accepts.every(isAcceptOption);
}

/**
 * Decodes a base64 encoded PAYMENT-REQUIRED header string into a structured object.
 * x402 SDKs encode the UTF-8 bytes of the JSON, so descriptions may contain any language.
 */
export function decodePaymentRequiredHeader(headerVal: string): DecodedChallenge | null {
  try {
    const payload: unknown = JSON.parse(base64ToUtf8(headerVal));
    return isDecodedChallenge(payload) ? payload : null;
  } catch {
    console.error('Failed to decode PAYMENT-REQUIRED header');
    return null;
  }
}

/**
 * Formats token amount into human-readable USD string based on network/decimals.
 */
export function formatTokenAmount(amountInt: string, decimals: number): string {
  try {
    if (!/^\d+$/.test(amountInt) || !Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
      return amountInt;
    }
    const bi = BigInt(amountInt);
    // Use bigint exponentiation so high-decimal tokens do not hit floating-point
    // precision loss from `10 ** decimals`.
    const divisor = 10n ** BigInt(decimals);
    const whole = bi / divisor;
    if (decimals === 0) return whole.toString();
    const remainder = bi % divisor;
    const remStr = remainder.toString().padStart(decimals, '0').slice(0, 4);
    return `${whole}.${remStr}`;
  } catch {
    return amountInt;
  }
}
