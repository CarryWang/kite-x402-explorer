/**
 * Base64-encodes text as UTF-8. btoa() alone accepts only Latin-1 code points,
 * while headers such as PAYMENT-REQUIRED carry UTF-8 JSON.
 */
export function encodeBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
