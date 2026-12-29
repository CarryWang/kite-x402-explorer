import { type Hex, hexToNumber, isAddress } from 'viem';
import { KITE_CHAINS } from '../types/kite.js';
import type { PaymentSignatureHeaderPayload } from '../types/x402.js';

const ZERO_ADDRESS_PATTERN = /^0x0{40}$/i;

function isNonZeroAddress(value: string): boolean {
  return isAddress(value, { strict: false }) && !ZERO_ADDRESS_PATTERN.test(value);
}

export const EIP3009_TYPES = {
  TransferWithAuthorization: [
    { name: 'from', type: 'address' },
    { name: 'to', type: 'address' },
    { name: 'value', type: 'uint256' },
    { name: 'validAfter', type: 'uint256' },
    { name: 'validBefore', type: 'uint256' },
    { name: 'nonce', type: 'bytes32' },
  ],
} as const;

// secp256k1 group order and its low-s half, as required by EIP-2.
const SECP256K1_N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const SECP256K1_HALF_N = SECP256K1_N >> 1n;

/**
 * Generates a cryptographically secure 32-byte hex nonce.
 */
export function generateRandomNonce(): `0x${string}` {
  const bytes = new Uint8Array(32);
  if (typeof crypto === 'undefined' || typeof crypto.getRandomValues !== 'function') {
    throw new Error('Secure randomness is required for payment authorization');
  }
  crypto.getRandomValues(bytes);
  return ('0x' + Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('')) as `0x${string}`;
}

/**
 * Splits a 65-byte hex signature (0x + 130 chars) into r, s, v
 */
export function splitSignature(sigHex: Hex): { r: Hex; s: Hex; v: number } {
  if (!/^0x[0-9a-fA-F]{130}$/.test(sigHex)) {
    throw new Error('Expected a 65-byte hex signature');
  }
  const clean = sigHex.slice(2);
  const rHex = clean.slice(0, 64);
  const sHex = clean.slice(64, 128);
  const rValue = BigInt('0x' + rHex);
  const sValue = BigInt('0x' + sHex);
  if (rValue === 0n || rValue >= SECP256K1_N ||
      sValue === 0n || sValue > SECP256K1_HALF_N) {
    throw new Error('Signature must use canonical nonzero r and low-s values');
  }
  const r = ('0x' + rHex) as Hex;
  const s = ('0x' + sHex) as Hex;
  let v = hexToNumber(('0x' + clean.slice(128, 130)) as Hex);
  if (v === 0 || v === 1) v += 27;
  if (v !== 27 && v !== 28) throw new Error('Invalid signature recovery value');
  return { r, s, v };
}

export interface BuildEIP3009Params {
  fromAddress: `0x${string}`;
  payToAddress: `0x${string}`;
  amountUnits: string;
  network: string;
  assetAddress: `0x${string}`;
  tokenName?: string;
  tokenVersion?: string;
  signTypedDataFn: (params: {
    domain: {
      name: string;
      version: string;
      chainId: number;
      verifyingContract: `0x${string}`;
    };
    types: typeof EIP3009_TYPES;
    primaryType: 'TransferWithAuthorization';
    message: {
      from: `0x${string}`;
      to: `0x${string}`;
      value: bigint;
      validAfter: bigint;
      validBefore: bigint;
      nonce: `0x${string}`;
    };
  }) => Promise<Hex>;
}

/**
 * Builds and signs a complete EIP-3009 authorization payload for Kite x402
 */
export async function createSignedEIP3009Payload(
  params: BuildEIP3009Params
): Promise<{ payload: PaymentSignatureHeaderPayload; base64Header: string }> {
  // 签名等待期间调用方可能复用参数；校验、签名输入和返回头须绑定同一组值。
  const {
    fromAddress, payToAddress, amountUnits, network, assetAddress,
    tokenName, tokenVersion, signTypedDataFn,
  } = params;
  if (!Object.prototype.hasOwnProperty.call(KITE_CHAINS, network)
    || KITE_CHAINS[network].network !== network) {
    throw new Error('Unsupported payment network: ' + network);
  }
  const kiteConfig = KITE_CHAINS[network];
  if (![fromAddress, payToAddress, assetAddress].every(isNonZeroAddress)) {
    throw new Error('Payment addresses must be valid nonzero 20-byte EVM addresses');
  }
  if (!/^[1-9][0-9]*$/.test(amountUnits) || BigInt(amountUnits) >= 2n ** 256n) {
    throw new Error('Payment amount must be a positive uint256 integer');
  }
  const chainId = kiteConfig.chainId;
  const domainName = tokenName || kiteConfig.eip712Domain.name;
  const domainVersion = tokenVersion || kiteConfig.eip712Domain.version;

  const nonce = generateRandomNonce();
  const validAfter = 0n;
  const validBefore = BigInt(Math.floor(Date.now() / 1000) + 3600); // 1 hour TTL
  const value = BigInt(amountUnits);

  const domain = {
    name: domainName,
    version: domainVersion,
    chainId,
    verifyingContract: assetAddress,
  };

  const message = {
    from: fromAddress,
    to: payToAddress,
    value,
    validAfter,
    validBefore,
    nonce,
  };

  const rawSig = await signTypedDataFn.call(params, {
    domain,
    types: EIP3009_TYPES,
    primaryType: 'TransferWithAuthorization',
    message,
  });

  const { r, s, v } = splitSignature(rawSig);

  const payload: PaymentSignatureHeaderPayload = {
    x402Version: 2,
    scheme: 'exact',
    network: network,
    authorization: {
      from: fromAddress,
      to: payToAddress,
      value: amountUnits,
      validAfter: Number(validAfter),
      validBefore: Number(validBefore),
      nonce,
      v,
      r,
      s,
    },
  };

  const base64Header = btoa(JSON.stringify(payload));
  return { payload, base64Header };
}
