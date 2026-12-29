import type { PaymentProofRecord } from '../types/proof.js';
import { KITE_CHAINS } from '../types/kite.js';

const address = /^0x[0-9a-fA-F]{40}$/;
const isAddress = (value: unknown): value is string => typeof value === 'string' && address.test(value);
const hash = /^0x[0-9a-fA-F]{64}$/;
const statuses = new Set(['settled', 'simulated', 'aborted_502', 'expired_sig', 'failed']);
export const proofTextFields = ['id', 'timestamp', 'serviceName', 'serviceDisplayName', 'endpointPath',
  'httpMethod', 'network', 'tokenSymbol', 'tokenAddress', 'amountFormatted',
  'amountRaw', 'payerAddress', 'payToAddress', 'status'] as const;

// Date.parse alone normalizes impossible calendar dates such as February 30.
export function isProofTimestamp(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  // Check the original calendar date before an offset can move it to a different day.
  const day = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i.exec(value)?.[1];
  if (!day || !Number.isFinite(Date.parse(value))) return false;
  const midnight = Date.parse(day);
  return Number.isFinite(midnight) && new Date(midnight).toISOString().slice(0, 10) === day;
}

export function proofRecordErrors(value: unknown): string[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return ['Expected a proof record object'];
  const record = value as Record<string, unknown>;
  const errors: string[] = [];
  for (const field of proofTextFields) {
    if (typeof record[field] !== 'string' || !record[field] || (record[field] as string).length > 8192)
      errors.push(`Invalid or missing ${field}`);
  }
  if (errors.length) return errors;
  if (!Object.hasOwn(KITE_CHAINS, record.network as string)) errors.push('Unsupported payment network');
  if (record.source !== undefined && record.source !== 'simulation' && record.source !== 'reported')
    errors.push('Unknown receipt source');
  if (!statuses.has(record.status as string)) errors.push('Unknown proof status');
  if (!isProofTimestamp(record.timestamp)) errors.push('Invalid timestamp');
  for (const field of ['tokenAddress', 'payerAddress', 'payToAddress'])
    if (!isAddress(record[field])) errors.push(`Invalid ${field}`);
  const amountRawValid = /^\d{1,78}$/.test(record.amountRaw as string) &&
    BigInt(record.amountRaw as string) < 2n ** 256n;
  if (!amountRawValid)
    errors.push('amountRaw must be an unsigned uint256 decimal string');
  if (!Number.isInteger(record.responseStatus) || (record.responseStatus as number) < 100 || (record.responseStatus as number) > 599)
    errors.push('Invalid HTTP response status');
  if (record.txHash !== undefined && (typeof record.txHash !== 'string' || !hash.test(record.txHash) ||
      /^0x0{64}$/.test(record.txHash)))
    errors.push('Invalid transaction hash: expected a nonzero bytes32 hash');
  if (record.status === 'settled' && !record.txHash) errors.push('A reported settlement must include a transaction hash');
  if (record.status === 'aborted_502' && record.txHash)
    errors.push('An aborted 502 record cannot include a transaction hash');
  if (record.eip3009Details !== undefined) {
    const auth = record.eip3009Details as Record<string, unknown> | null;
    if (!auth || typeof auth !== 'object' || !isAddress(auth.from) || !isAddress(auth.to) ||
      typeof auth.value !== 'string' || !/^\d{1,78}$/.test(auth.value) || BigInt(auth.value) >= 2n ** 256n ||
      typeof auth.nonce !== 'string' || !hash.test(auth.nonce) ||
      !Number.isSafeInteger(auth.validAfter) || !Number.isSafeInteger(auth.validBefore) ||
      (auth.validAfter as number) < 0 || (auth.validBefore as number) < (auth.validAfter as number))
      errors.push('Invalid EIP-3009 authorization fields');
    else if (amountRawValid && (auth.from.toLowerCase() !== (record.payerAddress as string).toLowerCase() ||
      auth.to.toLowerCase() !== (record.payToAddress as string).toLowerCase() ||
      BigInt(auth.value as string) !== BigInt(record.amountRaw as string)))
      errors.push('EIP-3009 authorization does not match payment fields');
    if (auth && typeof auth === 'object') {
      // 仅检查 ABI 字段形状；可选元数据通过校验不代表签名或链上结算已验证。
      if (auth.v !== undefined && (!Number.isInteger(auth.v) || (auth.v as number) < 0 || (auth.v as number) > 255))
        errors.push('Invalid EIP-3009 v: expected uint8');
      for (const field of ['r', 's'])
        if (auth[field] !== undefined && (typeof auth[field] !== 'string' || !hash.test(auth[field] as string)))
          errors.push(`Invalid EIP-3009 ${field}: expected bytes32`);
    }
  }
  return errors;
}

export function isProofRecord(value: unknown): value is PaymentProofRecord {
  return proofRecordErrors(value).length === 0;
}
