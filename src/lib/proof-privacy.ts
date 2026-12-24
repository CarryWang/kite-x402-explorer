import type { EIP3009AuthDetails, PaymentProofRecord } from '../types/proof.js';
import { proofTextFields } from './proof-schema.js';

// Raw challenges, responses and extensions can echo the entire signed header.
// Only validated scalar metadata and the unsigned authorization may reach logs, views or exports.
const publicFields = [...proofTextFields, 'responseStatus', 'source', 'txHash', 'eip3009Details'] as const;
const authorizationFields = ['from', 'to', 'value', 'validAfter', 'validBefore', 'nonce'] as const;

function hasExtraKeys(value: unknown, fields: readonly string[]): boolean {
  return !!value && typeof value === 'object' && Object.keys(value).some(key => !fields.includes(key));
}

export function hasPrivateFields(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  return hasExtraKeys(value, publicFields) ||
    ('eip3009Details' in value && hasExtraKeys(value.eip3009Details, authorizationFields));
}

function pick<T extends object, K extends keyof T>(record: T, fields: readonly K[]): Pick<T, K> {
  const result = {} as Pick<T, K>;
  for (const key of fields) {
    if (record[key] !== undefined) result[key] = record[key];
  }
  return result;
}

export function unsignedAuthorization(auth: EIP3009AuthDetails) {
  return pick(auth, authorizationFields);
}

/** Validate incoming records before projection so malformed signatures are still rejected. */
export function redactProof(record: PaymentProofRecord) {
  const clean = pick(record, publicFields);
  if (record.eip3009Details) {
    clean.eip3009Details = unsignedAuthorization(record.eip3009Details);
  }
  return clean;
}
