import { keccak256, toHex, type Hex } from 'viem';

/**
 * Delegated Session Allowance & Agent Sub-Account Manager for Kite Chain.
 *
 * Enables master agents or wallet owners to grant bounded, scoped micropayment allowances
 * to worker/sub-agents for autonomous x402 task execution.
 */

export interface DelegatedAllowanceConfig {
  sessionId: string;
  granter: `0x${string}`;
  delegateAgent: `0x${string}`;
  totalAllowanceUnits: bigint;
  spentUnits: bigint;
  validAfter: number;
  validBefore: number;
  allowedRecipients?: `0x${string}`[];
  isRevoked: boolean;
  createdAt: number;
}

export interface SessionSpendRequest {
  sessionId: string;
  delegateAgent: `0x${string}`;
  amountUnits: bigint;
  recipient: `0x${string}`;
  timestamp: number;
}

export interface SessionVerificationResult {
  isAuthorized: boolean;
  sessionId: string;
  remainingUnits: bigint;
  rejectionReason?: string;
  receiptHash?: Hex;
}

export interface SessionAuthorizationPolicy {
  /** Verify the grant against trusted storage or a grant signature. */
  verifyGrant: (allowance: DelegatedAllowanceConfig) => boolean;
  /** Authenticate the delegate's spend request using trusted external state. */
  verifySpend: (allowance: DelegatedAllowanceConfig, spend: SessionSpendRequest) => boolean;
  /** Server-controlled clock; defaults to the current Unix time. */
  currentTimestamp?: number;
}

/**
 * Validates standard 20-byte EVM address format.
 * RegExp.test() coerces its argument, so an array wrapping a valid address (or any
 * other object with a matching toString) must not pass: callers compare the value
 * with toLowerCase() and would throw instead of rejecting the record.
 */
export function isValidAddress(address: unknown): boolean {
  return typeof address === 'string' &&
    /^0x[0-9a-fA-F]{40}$/.test(address) &&
    !/^0x0{40}$/i.test(address);
}

function isValidStoredAllowance(allowance: DelegatedAllowanceConfig): boolean {
  if (typeof allowance.sessionId !== 'string' || allowance.sessionId.trim().length === 0) return false;
  if (typeof allowance.granter !== 'string' || !isValidAddress(allowance.granter)) return false;
  if (typeof allowance.delegateAgent !== 'string' || !isValidAddress(allowance.delegateAgent)) return false;
  if (allowance.granter.toLowerCase() === allowance.delegateAgent.toLowerCase()) return false;
  if (typeof allowance.totalAllowanceUnits !== 'bigint' || typeof allowance.spentUnits !== 'bigint') return false;
  if (typeof allowance.isRevoked !== 'boolean') return false;
  if (allowance.allowedRecipients !== undefined &&
      (!Array.isArray(allowance.allowedRecipients) ||
       !allowance.allowedRecipients.every(
         (recipient) => typeof recipient === 'string' && isValidAddress(recipient)))) return false;
  return true;
}

/**
 * Computes deterministic receipt hash for an approved session spend.
 */
export function hashSpendReceipt(
  sessionId: string,
  amount: bigint,
  recipient: string,
  timestamp: number
): Hex {
  // Content fingerprint only; possession of this hash does not prove a payment.
  return keccak256(toHex(JSON.stringify([sessionId, amount.toString(), recipient.toLowerCase(), timestamp])));
}

/**
 * Initializes a new delegated allowance contract record.
 */
export function createSessionAllowance(
  sessionId: string,
  granter: `0x${string}`,
  delegateAgent: `0x${string}`,
  totalAllowanceUnits: bigint,
  validAfter: number,
  validBefore: number,
  allowedRecipients?: `0x${string}`[]
): DelegatedAllowanceConfig {
  if (!sessionId || sessionId.trim().length === 0) {
    throw new Error('Session ID cannot be empty');
  }
  if (!isValidAddress(granter)) {
    throw new Error('Granter must be a valid non-zero EVM address');
  }
  if (!isValidAddress(delegateAgent)) {
    throw new Error('Delegate agent must be a valid non-zero EVM address');
  }
  if (granter.toLowerCase() === delegateAgent.toLowerCase()) {
    throw new Error('Granter and delegate agent cannot be the same address');
  }
  if (typeof totalAllowanceUnits !== 'bigint' || totalAllowanceUnits <= 0n) {
    throw new Error('Total allowance must be a strictly positive bigint');
  }
  if (!Number.isSafeInteger(validAfter) || validAfter < 0 ||
      !Number.isSafeInteger(validBefore) || validBefore < 0) {
    throw new Error('Validity window timestamps must be nonnegative safe integers');
  }
  if (validBefore <= validAfter) {
    throw new Error('Expiration (validBefore) must be strictly greater than validAfter');
  }

  if (allowedRecipients) {
    for (const r of allowedRecipients) {
      if (!isValidAddress(r)) {
        throw new Error(`Invalid allowed recipient address: ${r}`);
      }
    }
  }

  return {
    sessionId,
    granter,
    delegateAgent,
    totalAllowanceUnits,
    spentUnits: 0n,
    validAfter,
    validBefore,
    allowedRecipients: allowedRecipients ? [...allowedRecipients] : undefined,
    isRevoked: false,
    createdAt: Date.now(),
  };
}

/**
 * Validates an autonomous spend attempt against the delegated allowance limits.
 */
export function authorizeSessionSpend(
  allowance: DelegatedAllowanceConfig,
  spend: SessionSpendRequest,
  policy?: SessionAuthorizationPolicy
): SessionVerificationResult {
  // 非法存储记录不能通过复制或读取字段抛异常，也不能触发验证回调。
  if (!isValidStoredAllowance(allowance)) {
    return {
      isAuthorized: false,
      sessionId: typeof allowance.sessionId === 'string' ? allowance.sessionId : '',
      remainingUnits: 0n,
      rejectionReason: 'Session allowance record is malformed',
    };
  }
  // 只给验证器副本；成功后仍消费原始共享授权，避免顺序调用重复使用额度。
  const liveAllowance = allowance;
  allowance = { ...allowance, allowedRecipients: allowance.allowedRecipients && [...allowance.allowedRecipients] };
  spend = { ...spend };
  const grantCopy = () => ({ ...allowance, allowedRecipients: allowance.allowedRecipients && [...allowance.allowedRecipients] });
  const now = policy?.currentTimestamp ?? Math.floor(Date.now() / 1000);
  // 无效或不可信的验证上下文不能在本地预算和时效校验前触发验证回调。
  const trustedRejection = (remainingUnits: bigint): SessionVerificationResult => ({
    isAuthorized: false,
    sessionId: allowance.sessionId,
    remainingUnits,
    rejectionReason: 'Trusted grant and delegate-spend verification is required',
  });
  if (policy === undefined || !Number.isSafeInteger(now)) {
    return trustedRejection(allowance.totalAllowanceUnits - allowance.spentUnits);
  }

  if (spend.sessionId !== allowance.sessionId ||
      !isValidAddress(spend.delegateAgent) ||
      spend.delegateAgent.toLowerCase() !== allowance.delegateAgent.toLowerCase()) {
    return {
      isAuthorized: false,
      sessionId: allowance.sessionId,
      remainingUnits: allowance.totalAllowanceUnits - allowance.spentUnits,
      rejectionReason: 'Session ID or delegate agent does not match this allowance',
    };
  }

  if (allowance.spentUnits < 0n || allowance.spentUnits > allowance.totalAllowanceUnits) {
    return {
      isAuthorized: false,
      sessionId: allowance.sessionId,
      remainingUnits: 0n,
      rejectionReason: 'Allowance spent balance is invalid',
    };
  }
  if (allowance.isRevoked) {
    return {
      isAuthorized: false,
      sessionId: allowance.sessionId,
      remainingUnits: allowance.totalAllowanceUnits - allowance.spentUnits,
      rejectionReason: 'Session allowance has been revoked by the granter',
    };
  }

  if (!Number.isSafeInteger(allowance.validAfter) || allowance.validAfter < 0 ||
      !Number.isSafeInteger(allowance.validBefore) || allowance.validBefore < 0 ||
      allowance.validBefore <= allowance.validAfter) {
    return {
      isAuthorized: false,
      sessionId: allowance.sessionId,
      remainingUnits: allowance.totalAllowanceUnits - allowance.spentUnits,
      rejectionReason: 'Session allowance validity window is invalid',
    };
  }

  if (typeof spend.amountUnits !== 'bigint' || spend.amountUnits <= 0n) {
    return {
      isAuthorized: false,
      sessionId: allowance.sessionId,
      remainingUnits: allowance.totalAllowanceUnits - allowance.spentUnits,
      rejectionReason: 'Spend amount must be a strictly positive bigint',
    };
  }

  if (now < allowance.validAfter) {
    return {
      isAuthorized: false,
      sessionId: allowance.sessionId,
      remainingUnits: allowance.totalAllowanceUnits - allowance.spentUnits,
      rejectionReason: 'Session allowance is not yet active (timestamp < validAfter)',
    };
  }

  if (now > allowance.validBefore) {
    return {
      isAuthorized: false,
      sessionId: allowance.sessionId,
      remainingUnits: allowance.totalAllowanceUnits - allowance.spentUnits,
      rejectionReason: 'Session allowance has expired (timestamp > validBefore)',
    };
  }

  if (!isValidAddress(spend.recipient)) {
    return {
      isAuthorized: false,
      sessionId: allowance.sessionId,
      remainingUnits: allowance.totalAllowanceUnits - allowance.spentUnits,
      rejectionReason: 'Recipient must be a valid non-zero EVM address',
    };
  }

  if (allowance.allowedRecipients !== undefined) {
    const isAllowed = allowance.allowedRecipients.some(
      (r) => r.toLowerCase() === spend.recipient.toLowerCase()
    );
    if (!isAllowed) {
      return {
        isAuthorized: false,
        sessionId: allowance.sessionId,
        remainingUnits: allowance.totalAllowanceUnits - allowance.spentUnits,
        rejectionReason: 'Recipient address is not in the delegated allowlist',
      };
    }
  }

  const remaining = allowance.totalAllowanceUnits - allowance.spentUnits;
  if (spend.amountUnits > remaining) {
    return {
      isAuthorized: false,
      sessionId: allowance.sessionId,
      remainingUnits: remaining,
      rejectionReason: `Spend amount (${spend.amountUnits}) exceeds remaining session allowance (${remaining})`,
    };
  }

  let trusted = false;
  try {
    trusted = policy.verifyGrant(grantCopy()) === true && policy.verifySpend(grantCopy(), { ...spend }) === true;
  } catch {
    trusted = false;
  }
  // 若回调通过闭包或重入改了共享授权，旧快照不能继续批准消费。
  const unchanged = (Object.keys(allowance) as (keyof DelegatedAllowanceConfig)[]).every((key) =>
    key === 'allowedRecipients'
      ? JSON.stringify(liveAllowance.allowedRecipients) === JSON.stringify(allowance.allowedRecipients)
      : liveAllowance[key] === allowance[key]);
  if (!trusted || !unchanged) {
    return trustedRejection(remaining);
  }

  const receiptHash = hashSpendReceipt(
    allowance.sessionId,
    spend.amountUnits,
    spend.recipient,
    now
  );

  // Synchronously consume the shared record so sequential approvals cannot
  // reuse the same remaining balance. Distributed callers must persist this
  // update atomically; this local helper does not grant on-chain authority.
  liveAllowance.spentUnits = allowance.spentUnits + spend.amountUnits;

  return {
    isAuthorized: true,
    sessionId: allowance.sessionId,
    remainingUnits: remaining - spend.amountUnits,
    receiptHash,
  };
}
