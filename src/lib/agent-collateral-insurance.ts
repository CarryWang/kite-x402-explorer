import { isAddress, keccak256, stringToHex } from 'viem';

export type PolicyStatus = 'active' | 'claimed' | 'expired' | 'canceled';
export type ClaimStatus = 'pending' | 'approved' | 'rejected' | 'disbursed';

export interface InsurancePolicy {
  policyId: string;
  buyerAgent: `0x${string}`;
  targetServiceUrl: string;
  providerAgent: `0x${string}`;
  insuredAmountWei: bigint;
  premiumPaidWei: bigint;
  coverageDeadline: number;
  purchaseNonce: bigint;
  status: PolicyStatus;
  createdAt: number;
}

export interface InsuranceClaim {
  claimId: string;
  policyId: string;
  claimant: `0x${string}`;
  evidenceHash: `0x${string}`;
  failureStatusCode: number;
  status: ClaimStatus;
  disbursedAmountWei?: bigint;
  adjudicatedAt?: number;
  createdAt: number;
}

export interface InsurancePoolMetrics {
  totalUnderwrittenWei: bigint;
  totalPremiumsCollectedWei: bigint;
  totalClaimsPaidWei: bigint;
  activePoliciesCount: number;
  lossRatioBps: number; // Claims paid / Premiums collected (in bps)
}

export const BASE_PREMIUM_BPS = 200; // 2.0% base premium rate
export const BPS_DENOMINATOR = 10_000;

function assertMillisecondTimestamp(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} must be a non-negative whole millisecond timestamp`);
  }
}

/**
 * Derives a deterministic policy identifier.
 */
export function derivePolicyId(params: {
  buyerAgent: `0x${string}`;
  providerAgent: `0x${string}`;
  targetServiceUrl: string;
  insuredAmountWei: bigint;
  premiumPaidWei: bigint;
  coverageDeadline: number;
  createdAt: number;
  purchaseNonce: bigint;
}): string {
  const hash = keccak256(stringToHex(JSON.stringify([
    'policy-v2', params.buyerAgent.toLowerCase(), params.providerAgent.toLowerCase(),
    params.targetServiceUrl, params.insuredAmountWei.toString(), params.premiumPaidWei.toString(),
    params.coverageDeadline, params.createdAt, params.purchaseNonce.toString(),
  ])));
  return `policy-${hash.slice(2)}`;
}

/**
 * Derives a deterministic claim identifier.
 */
export function deriveClaimId(policyId: string, timestamp: number): string {
  const hash = keccak256(stringToHex(`claim:${policyId}:${timestamp}`));
  return `claim-${hash.slice(2, 14)}`;
}

/**
 * Calculates the required insurance premium for an x402 payment task.
 */
export function calculateInsurancePremium(params: {
  insuredAmountWei: bigint;
  providerReputationScore?: number; // 0 to 1000 (default 500)
}): bigint {
  if (!params || typeof params !== 'object' ||
      typeof params.insuredAmountWei !== 'bigint' || params.insuredAmountWei <= 0n) {
    throw new Error('Insured amount must be a positive bigint');
  }

  const suppliedScore = params.providerReputationScore ?? 500;
  if (!Number.isFinite(suppliedScore) || !Number.isInteger(suppliedScore)) {
    throw new Error('Reputation score must be a finite integer');
  }
  const score = Math.max(0, Math.min(1000, suppliedScore));
  // High reputation discount: up to 50% discount; low reputation surcharge: up to 100% surcharge
  const multiplierBps = 10_000 + (500 - score) * 10;
  // 保留有理数费率到最后一次整数除法，避免合法信誉分产生 199.8 bps 后 BigInt 抛异常。
  return (params.insuredAmountWei * BigInt(BASE_PREMIUM_BPS) * BigInt(multiplierBps)) /
    (10_000n * BigInt(BPS_DENOMINATOR));
}

/**
 * Purchases and activates an insurance policy for a pending x402 payment authorization.
 */
export function createInsurancePolicy(params: {
  buyerAgent: `0x${string}`;
  providerAgent: `0x${string}`;
  targetServiceUrl: string;
  insuredAmountWei: bigint;
  providerReputationScore?: number;
  coverageDurationSeconds?: number;
  purchaseNonce?: bigint;
  timestamp?: number;
}, verifyPremiumPayment?: (params: { buyerAgent: `0x${string}`; insuredAmountWei: bigint }, premiumWei: bigint) => boolean): InsurancePolicy {
  // 保费确认绑定本次安装的承保条款，回调不能改写保额或付款方。
  params = { ...params };
  if (!isAddress(params.buyerAgent) || /^0x0{40}$/i.test(params.buyerAgent)) {
    throw new Error(`Invalid buyer agent address: ${params.buyerAgent}`);
  }
  if (!isAddress(params.providerAgent) || /^0x0{40}$/i.test(params.providerAgent)) {
    throw new Error(`Invalid provider agent address: ${params.providerAgent}`);
  }
  if (!params.targetServiceUrl) {
    throw new Error('Target service URL cannot be empty');
  }

  const createdAt = params.timestamp ?? Date.now();
  const duration = params.coverageDurationSeconds ?? 3600; // 1 hour coverage default
  if (!Number.isSafeInteger(createdAt) || createdAt < 0 || !Number.isSafeInteger(duration) || duration <= 0) {
    throw new Error('Invalid policy time or coverage duration');
  }
  const coverageDeadline = createdAt + duration * 1000;
  if (!Number.isSafeInteger(coverageDeadline)) {
    throw new Error('Invalid coverage deadline');
  }
  const purchaseNonce = params.purchaseNonce ?? BigInt(`0x${Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')}`);
  if (typeof purchaseNonce !== 'bigint' || purchaseNonce < 0n || purchaseNonce >= 1n << 256n) {
    throw new Error('Invalid purchase nonce');
  }

  const premiumPaidWei = calculateInsurancePremium({
    insuredAmountWei: params.insuredAmountWei,
    providerReputationScore: params.providerReputationScore,
  });
  if (verifyPremiumPayment?.({ ...params }, premiumPaidWei) !== true) {
    throw new Error('Verified premium payment required');
  }

  const policyId = derivePolicyId({
    buyerAgent: params.buyerAgent,
    providerAgent: params.providerAgent,
    targetServiceUrl: params.targetServiceUrl,
    insuredAmountWei: params.insuredAmountWei,
    premiumPaidWei,
    coverageDeadline,
    createdAt,
    purchaseNonce,
  });

  return {
    policyId,
    buyerAgent: params.buyerAgent,
    providerAgent: params.providerAgent,
    targetServiceUrl: params.targetServiceUrl,
    insuredAmountWei: params.insuredAmountWei,
    premiumPaidWei,
    coverageDeadline,
    purchaseNonce,
    status: 'active',
    createdAt,
  };
}

/**
 * Submits a failure claim against an active insurance policy.
 */
export function submitInsuranceClaim(
  policy: InsurancePolicy,
  params: {
    claimant: `0x${string}`;
    evidenceHash: `0x${string}`;
    failureStatusCode: number;
    timestamp?: number;
  },
  verifyClaimant?: (policy: InsurancePolicy, claimant: `0x${string}`) => boolean,
): { policy: InsurancePolicy; claim: InsuranceClaim } {
  // 身份验证和理赔记录均使用调用开始时的保单及证据。
  policy = { ...policy };
  params = { ...params };
  if (typeof params.claimant !== 'string' || params.claimant.trim().length === 0) {
    throw new Error('Claimant must be a non-empty address');
  }
  if (typeof params.evidenceHash !== 'string' || !/^0x[0-9a-fA-F]+$/.test(params.evidenceHash) ||
      /^0x0+$/i.test(params.evidenceHash)) {
    throw new Error('Claim evidence hash must be a non-zero hex string');
  }
  if (!Number.isInteger(params.failureStatusCode) || params.failureStatusCode < 400 || params.failureStatusCode > 599) {
    throw new Error('Claim failure status code must be an HTTP error status from 400 to 599');
  }
  if (policy.status !== 'active') {
    throw new Error(`Cannot submit claim on policy in status: ${policy.status}`);
  }
  if (policy.buyerAgent.toLowerCase() !== params.claimant.toLowerCase()) {
    throw new Error('Only the policyholder buyer can submit a claim');
  }

  const now = params.timestamp ?? Date.now();
  assertMillisecondTimestamp(now, 'Claim timestamp');
  if (now < policy.createdAt) {
    throw new Error('Claim timestamp cannot precede policy creation');
  }
  if (now > policy.coverageDeadline) {
    throw new Error('Policy coverage has expired');
  }
  if (verifyClaimant?.({ ...policy }, params.claimant) !== true) {
    throw new Error('Verified claimant identity required');
  }

  const claimId = deriveClaimId(policy.policyId, now);

  const claim: InsuranceClaim = {
    claimId,
    policyId: policy.policyId,
    claimant: params.claimant,
    evidenceHash: params.evidenceHash,
    failureStatusCode: params.failureStatusCode,
    status: 'pending',
    createdAt: now,
  };

  const updatedPolicy: InsurancePolicy = {
    ...policy,
    status: 'claimed',
  };

  return { policy: updatedPolicy, claim };
}

/**
 * Adjudicates and disburses an approved claim.
 */
export function disburseInsuranceClaim(
  claim: InsuranceClaim,
  policy: InsurancePolicy,
  timestamp: number = Date.now(),
  verifyDisbursement?: (claim: InsuranceClaim, policy: InsurancePolicy) => boolean,
): InsuranceClaim {
  // 审批回调只接收副本，实际赔付不能被扩展成另一张保单或保额。
  claim = { ...claim };
  policy = { ...policy };
  if (claim.status !== 'pending') {
    throw new Error(`Cannot disburse claim in status: ${claim.status}`);
  }
  if (claim.policyId !== policy.policyId || claim.claimant.toLowerCase() !== policy.buyerAgent.toLowerCase() || policy.status !== 'claimed') {
    throw new Error('Claim policy mismatch or policy not claimed');
  }
  assertMillisecondTimestamp(timestamp, 'Disbursement timestamp');
  if (Number.isSafeInteger(claim.createdAt) && timestamp < claim.createdAt) {
    throw new Error('Disbursement timestamp cannot precede claim creation');
  }
  if (verifyDisbursement?.({ ...claim }, { ...policy }) !== true) {
    throw new Error('Verified adjudication and payout required before disbursement');
  }

  return {
    ...claim,
    status: 'disbursed',
    disbursedAmountWei: policy.insuredAmountWei,
    adjudicatedAt: timestamp,
  };
}
