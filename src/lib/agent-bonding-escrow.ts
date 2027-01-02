import { isAddress, keccak256, stringToHex } from 'viem';

export type BondStatus = 'active' | 'unbonding' | 'slashed' | 'withdrawn';

export type SlashReason = 'sla_breach' | 'invalid_attestation' | 'byzantine_disagreement';

export interface AgentBondRecord {
  bondId: string;
  agentAddress: `0x${string}`;
  stakedAmountWei: bigint;
  activeLockedWei: bigint;
  unbondingAmountWei: bigint;
  unbondingCooldownDeadline: number | null;
  status: BondStatus;
  reputationScore: number; // Scale: 0 to 1000 (default 500)
  registeredAt: number;
  lastActivityAt: number;
}

export interface SlashEvent {
  slashId: string;
  bondId: string;
  slashedWei: bigint;
  beneficiary: `0x${string}`;
  reason: SlashReason;
  evidenceHash: `0x${string}`;
  timestamp: number;
}

export interface BondTierInfo {
  tierName: 'unverified' | 'bronze' | 'silver' | 'gold' | 'sovereign';
  maxConcurrentTasks: number;
  maxTaskAllocationWei: bigint;
  creditMultiplier: number;
}

export const MIN_BOND_AMOUNT_WEI = 10_000_000n; // 10 units at 6 decimals (e.g., 10 USDC)
export const DEFAULT_UNBONDING_COOLDOWN_SECONDS = 7 * 86400; // 7 days

const ZERO_ADDRESS_PATTERN = /^0x0{40}$/i;
const SLASH_REASONS: readonly SlashReason[] = ['sla_breach', 'invalid_attestation', 'byzantine_disagreement'];
const EVIDENCE_HASH_PATTERN = /^0x[0-9a-fA-F]{64}$/;

// viem's isAddress() tests its argument with a RegExp, which stringifies arrays
// and objects with a toString method. Require an actual string address first.
function isNonZeroAddress(value: unknown): value is `0x${string}` {
  return typeof value === 'string' && isAddress(value, { strict: false }) && !ZERO_ADDRESS_PATTERN.test(value);
}

// 时锁只接受精确的毫秒时钟，非法值不能绕过冷却期或产生无限期记录。
function assertBondTimestamp(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError('Bond timestamp must be a nonnegative safe integer');
  }
}

/**
 * Derives a deterministic bond identifier from agent address and nonce timestamp.
 */
export function deriveBondId(agentAddress: `0x${string}`, timestamp: number): string {
  const digest = keccak256(stringToHex(`bond:${agentAddress.toLowerCase()}:${timestamp}`));
  return `bond-${digest.slice(2, 14)}`;
}

/**
 * Initializes a new staked bond record for an autonomous agent.
 */
export function createAgentBond(params: {
  agentAddress: `0x${string}`;
  depositWei: bigint;
  timestamp?: number;
}): AgentBondRecord {
  const { agentAddress, depositWei } = params;
  const now = params.timestamp ?? Date.now();
  assertBondTimestamp(now);

  if (!isNonZeroAddress(agentAddress)) {
    throw new Error(`Invalid agent address: ${String(agentAddress)}`);
  }
  if (typeof depositWei !== 'bigint') {
    throw new Error('Deposit amount must be a bigint');
  }
  if (depositWei < MIN_BOND_AMOUNT_WEI) {
    throw new Error(
      `Deposit amount ${depositWei.toString()} wei is below minimum requirement of ${MIN_BOND_AMOUNT_WEI.toString()} wei`
    );
  }

  const bondId = deriveBondId(agentAddress, now);

  return {
    bondId,
    agentAddress,
    stakedAmountWei: depositWei,
    activeLockedWei: 0n,
    unbondingAmountWei: 0n,
    unbondingCooldownDeadline: null,
    status: 'active',
    reputationScore: 500,
    registeredAt: now,
    lastActivityAt: now,
  };
}

/**
 * Computes agent tier and capacity limits based on active stake and reputation.
 */
export function calculateBondTier(bond: AgentBondRecord): BondTierInfo {
  if (bond.status !== 'active') {
    return {
      tierName: 'unverified',
      maxConcurrentTasks: 0,
      maxTaskAllocationWei: 0n,
      creditMultiplier: 0,
    };
  }

  const effectiveScore = bond.reputationScore;
  const stake = bond.stakedAmountWei;

  if (stake >= 1_000_000_000n && effectiveScore >= 900) {
    return {
      tierName: 'sovereign',
      maxConcurrentTasks: 100,
      maxTaskAllocationWei: stake * 2n,
      creditMultiplier: 2.0,
    };
  }
  if (stake >= 250_000_000n && effectiveScore >= 750) {
    return {
      tierName: 'gold',
      maxConcurrentTasks: 30,
      maxTaskAllocationWei: (stake * 15n) / 10n,
      creditMultiplier: 1.5,
    };
  }
  if (stake >= 50_000_000n && effectiveScore >= 600) {
    return {
      tierName: 'silver',
      maxConcurrentTasks: 10,
      maxTaskAllocationWei: stake,
      creditMultiplier: 1.0,
    };
  }
  if (stake >= MIN_BOND_AMOUNT_WEI && effectiveScore >= 400) {
    return {
      tierName: 'bronze',
      maxConcurrentTasks: 3,
      maxTaskAllocationWei: stake / 2n,
      creditMultiplier: 0.8,
    };
  }

  return {
    tierName: 'unverified',
    maxConcurrentTasks: 1,
    maxTaskAllocationWei: MIN_BOND_AMOUNT_WEI / 4n,
    creditMultiplier: 0.5,
  };
}

/**
 * Locks a portion of the agent's available stake against an in-progress compute task.
 */
export function lockTaskCapacity(
  bond: AgentBondRecord,
  requiredWei: bigint,
  now = Date.now()
): AgentBondRecord {
  assertBondTimestamp(now);
  if (bond.status !== 'active') {
    throw new Error(`Cannot lock capacity on agent bond with status '${bond.status}'`);
  }
  if (typeof requiredWei !== 'bigint' || requiredWei <= 0n) {
    throw new Error('Task allocation requirement must be a strictly positive bigint');
  }

  const available = bond.stakedAmountWei - bond.activeLockedWei;
  if (available < requiredWei) {
    throw new Error(
      `Insufficient available stake: required ${requiredWei.toString()} wei, but only ${available.toString()} wei available`
    );
  }

  return {
    ...bond,
    activeLockedWei: bond.activeLockedWei + requiredWei,
    lastActivityAt: now,
  };
}

/**
 * Releases locked task capacity and updates reputation score based on task outcome.
 */
export function releaseTaskCapacity(
  bond: AgentBondRecord,
  releasedWei: bigint,
  success: boolean,
  now = Date.now()
): AgentBondRecord {
  assertBondTimestamp(now);
  if (bond.status === 'withdrawn') {
    throw new Error(`Cannot release capacity on agent bond with status '${bond.status}'`);
  }
  if (typeof releasedWei !== 'bigint' || releasedWei <= 0n) {
    throw new Error('Released allocation amount must be strictly positive');
  }
  if (releasedWei > bond.activeLockedWei) {
    throw new Error(
      `Cannot release ${releasedWei.toString()} wei exceeding active locked amount ${bond.activeLockedWei.toString()} wei`
    );
  }

  let newReputation = bond.reputationScore;
  if (success) {
    newReputation = Math.min(1000, newReputation + 5);
  } else {
    newReputation = Math.max(0, newReputation - 25);
  }

  const remainingLockedWei = bond.activeLockedWei - releasedWei;
  const keepsUnbonding = bond.status === 'unbonding' && bond.unbondingAmountWei > 0n;
  const nextStatus: BondStatus = keepsUnbonding
    ? 'unbonding'
    : bond.stakedAmountWei < MIN_BOND_AMOUNT_WEI || remainingLockedWei > bond.stakedAmountWei
      ? 'slashed'
      : 'active';

  return {
    ...bond,
    activeLockedWei: remainingLockedWei,
    reputationScore: newReputation,
    status: nextStatus,
    lastActivityAt: now,
  };
}

/**
 * Executes a punitive bond slash following an adjudicated protocol violation.
 */
export function slashBond(
  bond: AgentBondRecord,
  slashBps: number,
  beneficiary: `0x${string}`,
  reason: SlashReason,
  evidenceHash: `0x${string}`,
  now = Date.now()
): { updatedBond: AgentBondRecord; slashEvent: SlashEvent } {
  assertBondTimestamp(now);
  if (bond.status !== 'active' && bond.status !== 'unbonding') {
    throw new Error(`Cannot slash bond with terminal status '${bond.status}'`);
  }
  if (!isNonZeroAddress(beneficiary)) {
    throw new Error(`Invalid beneficiary address: ${String(beneficiary)}`);
  }
  if (!Number.isInteger(slashBps) || slashBps <= 0 || slashBps > 10000) {
    throw new Error(`Slash basis points must be between 1 and 10000, received ${slashBps}`);
  }
  if (!SLASH_REASONS.includes(reason)) {
    throw new Error(`Unknown slash reason: ${String(reason)}`);
  }
  if (typeof evidenceHash !== 'string' || !EVIDENCE_HASH_PATTERN.test(evidenceHash)) {
    throw new Error('Invalid 32-byte cryptographic evidence hash');
  }

  const totalSlashable = bond.stakedAmountWei + bond.unbondingAmountWei;
  if (totalSlashable <= 0n) {
    throw new Error('Bond has no slashable stake');
  }
  const slashFraction = (totalSlashable * BigInt(slashBps)) / 10000n;
  const slashedWei = slashFraction > 0n ? slashFraction : 1n;
  const slashFromUnbonding = bond.unbondingAmountWei < slashedWei ? bond.unbondingAmountWei : slashedWei;
  const remainingUnbonding = bond.unbondingAmountWei - slashFromUnbonding;
  const remainingStake = bond.stakedAmountWei - (slashedWei - slashFromUnbonding);

  const slashEvent: SlashEvent = {
    slashId: `slash-${keccak256(stringToHex(`${bond.bondId}:${evidenceHash}:${now}`)).slice(2, 14)}`,
    bondId: bond.bondId,
    slashedWei,
    beneficiary,
    reason,
    evidenceHash,
    timestamp: now,
  };

  // 清算全部待解绑余额后，仍有充足质押的活跃 bond 必须回到 active，
  // 不能停留在 unbondingAmountWei 为 0 的假解绑状态而失去可用额度。
  const keepsUnbonding = bond.status === 'unbonding' && remainingUnbonding > 0n;
  const newStatus: BondStatus =
    keepsUnbonding
      ? 'unbonding'
      : remainingStake + remainingUnbonding < MIN_BOND_AMOUNT_WEI || remainingStake < bond.activeLockedWei
        ? 'slashed'
        : 'active';

  const updatedBond: AgentBondRecord = {
    ...bond,
    stakedAmountWei: remainingStake,
    unbondingAmountWei: remainingUnbonding,
    unbondingCooldownDeadline: remainingUnbonding > 0n ? bond.unbondingCooldownDeadline : null,
    activeLockedWei: bond.activeLockedWei,
    reputationScore: Math.max(0, bond.reputationScore - Math.floor(slashBps / 20)),
    status: newStatus,
    lastActivityAt: now,
  };

  return { updatedBond, slashEvent };
}

/**
 * Initiates an unbonding cooldown window to withdraw staked bond capital.
 */
export function initiateUnbonding(
  bond: AgentBondRecord,
  unbondWei: bigint,
  cooldownSeconds = DEFAULT_UNBONDING_COOLDOWN_SECONDS,
  now = Date.now()
): AgentBondRecord {
  assertBondTimestamp(now);
  if (bond.status !== 'active' && bond.status !== 'slashed') {
    throw new Error(`Cannot initiate unbonding from status '${bond.status}'`);
  }
  if (bond.activeLockedWei > 0n) {
    throw new Error(
      `Cannot initiate unbonding while ${bond.activeLockedWei.toString()} wei is actively locked in compute tasks`
    );
  }
  if (typeof unbondWei !== 'bigint' || unbondWei <= 0n) {
    throw new Error('Unbonding amount must be a strictly positive bigint');
  }
  if (unbondWei > bond.stakedAmountWei) {
    throw new Error(
      `Cannot unbond ${unbondWei.toString()} wei exceeding current stake ${bond.stakedAmountWei.toString()} wei`
    );
  }
  if (!Number.isSafeInteger(cooldownSeconds) || cooldownSeconds <= 0) {
    throw new Error('Unbonding cooldown must be a positive whole number of seconds');
  }

  const remainingStake = bond.stakedAmountWei - unbondWei;
  const cooldownDeadline = now + cooldownSeconds * 1000;
  assertBondTimestamp(cooldownDeadline);

  return {
    ...bond,
    stakedAmountWei: remainingStake,
    unbondingAmountWei: bond.unbondingAmountWei + unbondWei,
    unbondingCooldownDeadline: cooldownDeadline,
    status: 'unbonding',
    lastActivityAt: now,
  };
}

/**
 * Finalizes unbonding withdrawal once the required time-lock cooldown period expires.
 */
export function finalizeWithdrawal(
  bond: AgentBondRecord,
  now = Date.now()
): { updatedBond: AgentBondRecord; withdrawnWei: bigint } {
  assertBondTimestamp(now);
  if (bond.status !== 'unbonding') {
    throw new Error(`Cannot finalize withdrawal on bond with status '${bond.status}'`);
  }
  const deadline = bond.unbondingCooldownDeadline;
  if (deadline === null) {
    throw new Error('Unbonding cooldown period has not elapsed yet. 0 seconds remaining.');
  }
  if (!Number.isSafeInteger(deadline) || deadline < 0) {
    throw new Error('Unbonding cooldown deadline is invalid');
  }
  if (now < deadline) {
    const remainingSeconds = Math.ceil((deadline - now) / 1000);
    throw new Error(
      `Unbonding cooldown period has not elapsed yet. ${remainingSeconds} seconds remaining.`
    );
  }

  const withdrawnWei = bond.unbondingAmountWei;
  const newStatus: BondStatus = bond.stakedAmountWei === 0n
    ? 'withdrawn'
    : bond.stakedAmountWei < MIN_BOND_AMOUNT_WEI || bond.activeLockedWei > bond.stakedAmountWei
      ? 'slashed'
      : 'active';

  const updatedBond: AgentBondRecord = {
    ...bond,
    unbondingAmountWei: 0n,
    unbondingCooldownDeadline: null,
    status: newStatus,
    lastActivityAt: now,
  };

  return { updatedBond, withdrawnWei };
}
