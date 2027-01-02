/**
 * Gasless Paymaster Relay & Sponsored Micropayments
 *
 * Implements ERC-4337 / EIP-712 paymaster mechanics for x402 micropayments.
 * Allows autonomous agents holding ERC-20 utility tokens (like USD stablecoins on Kite Chain)
 * to execute micropayment transactions without needing native gas currency,
 * supported by underwritten sponsorship pools.
 */

export interface PaymasterPolicy {
  maxGasLimitPerTx: bigint;
  allowedTokens: string[];
  dailyAgentGasCapWei: bigint;
  whitelistedAgents?: string[];
  blacklistedAgents?: string[];
}

export interface SponsorshipPool {
  poolId: string;
  sponsor: string;
  balanceWei: bigint;
  spentWei: bigint;
  policy: PaymasterPolicy;
  agentDailySpend: Map<string, { date: string; spentWei: bigint }>;
  consumedNonces: Set<string>;
  createdAt: number;
}

export interface RelayRequest {
  agent: string;
  token: string;
  amount: bigint;
  estimatedGas: bigint;
  nonce: string;
  signature: string;
  timestamp?: number;
}

export interface SponsoredReceipt {
  relayTxId: string;
  poolId: string;
  agent: string;
  sponsoredGasWei: bigint;
  gasPriceWei: bigint;
  totalCostWei: bigint;
  remainingPoolBalanceWei: bigint;
  timestamp: number;
  status: 'sponsored' | 'rejected';
}

export interface PaymasterMetrics {
  totalPools: number;
  totalBalanceWei: bigint;
  totalSpentWei: bigint;
  activeSponsors: number;
}

const EVM_ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const ZERO_ADDRESS_PATTERN = /^0x0{40}$/i;

function isValidAddress(value: unknown): value is string {
  return typeof value === 'string' &&
    EVM_ADDRESS_PATTERN.test(value) &&
    !ZERO_ADDRESS_PATTERN.test(value);
}

/**
 * Creates a new Paymaster sponsorship pool with the given initial deposit and policy.
 */
export function createPaymasterPool(params: {
  poolId: string;
  sponsor: string;
  initialDepositWei: bigint;
  policy: PaymasterPolicy;
}, verifyFunding?: (params: { poolId: string; sponsor: string; initialDepositWei: bigint }) => boolean): SponsorshipPool {
  // 安装条款与验证使用同一快照，嵌套策略数组也不能被回调改写。
  params = structuredClone(params);
  const policyError = paymasterPolicyError(params.policy);
  if (policyError) throw new Error(policyError);
  if (!params.poolId || params.poolId.trim() === '') {
    throw new Error('poolId must not be empty');
  }
  if (!isValidAddress(params.sponsor)) {
    throw new Error('sponsor must be a valid non-zero 20-byte hex address');
  }
  if (typeof params.initialDepositWei !== 'bigint' || params.initialDepositWei <= 0n) {
    throw new Error('initialDepositWei must be a positive bigint');
  }
  if (verifyFunding?.(structuredClone(params)) !== true) {
    throw new Error('Verified sponsor funding required');
  }
  if (params.policy.maxGasLimitPerTx <= 0n) {
    throw new Error('maxGasLimitPerTx must be positive');
  }
  if (!params.policy || typeof params.policy !== 'object' || !Array.isArray(params.policy.allowedTokens) ||
      params.policy.allowedTokens.some((token) => !isValidAddress(token))) {
    throw new Error('allowedTokens must contain valid non-zero addresses');
  }
  for (const [label, agents] of [['whitelistedAgents', params.policy.whitelistedAgents],
    ['blacklistedAgents', params.policy.blacklistedAgents]] as const) {
    if (agents !== undefined && (!Array.isArray(agents) || agents.some((agent) => !isValidAddress(agent)))) {
      throw new Error(`${label} must contain valid non-zero addresses`);
    }
  }

  return {
    poolId: params.poolId,
    sponsor: params.sponsor.toLowerCase(),
    balanceWei: params.initialDepositWei,
    spentWei: 0n,
    policy: {
      ...params.policy,
      allowedTokens: params.policy.allowedTokens.map((t) => t.toLowerCase()),
      whitelistedAgents: params.policy.whitelistedAgents?.map((a) => a.toLowerCase()),
      blacklistedAgents: params.policy.blacklistedAgents?.map((a) => a.toLowerCase()),
    },
    agentDailySpend: new Map(),
    consumedNonces: new Set(),
    createdAt: Date.now(),
  };
}

/**
 * Deposits additional gas funds into an existing sponsorship pool.
 */
export function depositGasToPool(pool: SponsorshipPool, amountWei: bigint, verifyDeposit?: (pool: SponsorshipPool, amountWei: bigint) => boolean): SponsorshipPool {
  if (typeof amountWei !== 'bigint' || amountWei <= 0n) {
    throw new Error('deposit amount must be a positive bigint');
  }
  pool = structuredClone(pool);
  if (!pool || typeof pool !== 'object' || typeof pool.balanceWei !== 'bigint' || pool.balanceWei < 0n) {
    throw new Error('Pool balance must be a non-negative bigint');
  }
  if (verifyDeposit?.(structuredClone(pool), amountWei) !== true) {
    throw new Error('Verified gas deposit required');
  }
  return {
    ...pool,
    balanceWei: pool.balanceWei + amountWei,
  };
}

/**
 * Validates whether an incoming agent relay request is eligible for gas sponsorship.
 */
export function validateSponsorshipEligibility(
  pool: SponsorshipPool,
  request: RelayRequest,
  gasPriceWei: bigint
): { eligible: boolean; reason?: string } {
  if (!isValidAddress(request.agent)) {
    return { eligible: false, reason: 'agent must be a valid non-zero EVM address' };
  }
  if (!isValidAddress(request.token)) {
    return { eligible: false, reason: 'token must be a valid non-zero EVM address' };
  }
  const agentLower = request.agent.toLowerCase();
  const tokenLower = request.token.toLowerCase();
  if (typeof request.estimatedGas !== 'bigint' || typeof request.amount !== 'bigint' ||
      typeof gasPriceWei !== 'bigint' ||
      request.estimatedGas <= 0n || gasPriceWei <= 0n || request.amount <= 0n) {
    return { eligible: false, reason: 'gas, gas price, and payment amount must be positive bigints' };
  }
  if (typeof request.nonce !== 'string' || request.nonce.trim().length === 0 ||
      pool.consumedNonces.has(`${agentLower}:${request.nonce}`)) {
    return { eligible: false, reason: 'nonce missing or already consumed' };
  }

  // Validate the whole policy before reading its address lists; restored pools may
  // carry a missing or non-array list that would otherwise throw a TypeError.
  const policyError = paymasterPolicyError(pool.policy);
  if (policyError) {
    return { eligible: false, reason: `sponsorship policy is invalid: ${policyError}` };
  }

  // Policy lists may contain checksummed addresses (for example, restored pool state);
  // compare them case-insensitively like request addresses.
  const policyHasAgent = (agents: readonly string[] | undefined) =>
    agents?.some((agent) => agent.toLowerCase() === agentLower) ?? false;

  if (policyHasAgent(pool.policy.blacklistedAgents)) {
    return { eligible: false, reason: 'agent is blacklisted from gas sponsorship' };
  }

  if (
    pool.policy.whitelistedAgents &&
    pool.policy.whitelistedAgents.length > 0 &&
    !policyHasAgent(pool.policy.whitelistedAgents)
  ) {
    return { eligible: false, reason: 'agent is not in sponsor whitelist' };
  }

  if (!pool.policy.allowedTokens.some((token) => token.toLowerCase() === tokenLower)) {
    return { eligible: false, reason: `token ${request.token} not supported by paymaster policy` };
  }

  if (request.estimatedGas > pool.policy.maxGasLimitPerTx) {
    return { eligible: false, reason: `estimated gas ${request.estimatedGas} exceeds max limit ${pool.policy.maxGasLimitPerTx}` };
  }

  const estimatedCost = request.estimatedGas * gasPriceWei;
  if (estimatedCost > pool.balanceWei) {
    return { eligible: false, reason: 'insufficient pool gas funds for sponsorship' };
  }

  // Check daily limit
  const today = new Date().toISOString().slice(0, 10);
  const currentDaily = pool.agentDailySpend.get(agentLower);
  const currentSpent = currentDaily && currentDaily.date === today ? currentDaily.spentWei : 0n;

  if (currentSpent + estimatedCost > pool.policy.dailyAgentGasCapWei) {
    return { eligible: false, reason: 'agent daily gas sponsorship cap exceeded' };
  }

  return { eligible: true };
}

/**
 * Executes a sponsored relay transaction, updating the pool balance and recording daily usage.
 */
export function executeSponsoredRelay(
  pool: SponsorshipPool,
  request: RelayRequest,
  gasPriceWei: bigint,
  verifyRequest?: (pool: SponsorshipPool, request: RelayRequest) => boolean,
): { receipt: SponsoredReceipt; updatedPool: SponsorshipPool } {
  // 资格、成本、nonce 和账本更新绑定同一状态；验证器只接触隔离副本。
  pool = structuredClone(pool);
  request = { ...request };
  const check = validateSponsorshipEligibility(pool, request, gasPriceWei);
  if (!check.eligible) {
    throw new Error(`Sponsorship rejected: ${check.reason}`);
  }
  if (verifyRequest?.(structuredClone(pool), { ...request }) !== true) {
    throw new Error('Verified signed relay request required');
  }

  const totalCostWei = request.estimatedGas * gasPriceWei;
  const newBalance = pool.balanceWei - totalCostWei;
  const newSpent = pool.spentWei + totalCostWei;

  const agentLower = request.agent.toLowerCase();
  const today = new Date().toISOString().slice(0, 10);
  const currentDaily = pool.agentDailySpend.get(agentLower);
  const priorSpent = currentDaily && currentDaily.date === today ? currentDaily.spentWei : 0n;

  const updatedDaily = new Map(pool.agentDailySpend);
  updatedDaily.set(agentLower, {
    date: today,
    spentWei: priorSpent + totalCostWei,
  });

  const updatedPool: SponsorshipPool = {
    ...pool,
    balanceWei: newBalance,
    spentWei: newSpent,
    agentDailySpend: updatedDaily,
    consumedNonces: new Set([...pool.consumedNonces, `${agentLower}:${request.nonce}`]),
  };

  const receipt: SponsoredReceipt = {
    relayTxId: `relay_${Date.now()}_${request.nonce.slice(0, 8)}`,
    poolId: pool.poolId,
    agent: agentLower,
    sponsoredGasWei: request.estimatedGas,
    gasPriceWei,
    totalCostWei,
    remainingPoolBalanceWei: newBalance,
    timestamp: Date.now(),
    status: 'sponsored',
  };

  return { receipt, updatedPool };
}

/**
 * Calculates aggregate telemetry across multiple sponsorship pools.
 */
export function getPaymasterMetrics(pools: SponsorshipPool[]): PaymasterMetrics {
  const sponsors = new Set<string>();
  let totalBalance = 0n;
  let totalSpent = 0n;

  for (const pool of pools) {
    sponsors.add(pool.sponsor);
    totalBalance += pool.balanceWei;
    totalSpent += pool.spentWei;
  }

  return {
    totalPools: pools.length,
    totalBalanceWei: totalBalance,
    totalSpentWei: totalSpent,
    activeSponsors: sponsors.size,
  };
}

const POLICY_ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const POLICY_ZERO_ADDRESS_PATTERN = /^0x0{40}$/i;

function isValidPolicyAddress(value: unknown): value is string {
  return typeof value === 'string' &&
    POLICY_ADDRESS_PATTERN.test(value) &&
    !POLICY_ZERO_ADDRESS_PATTERN.test(value);
}

function paymasterPolicyError(policy: unknown): string | null {
  if (!policy || typeof policy !== 'object' || Array.isArray(policy)) {
    return 'policy must be an object';
  }
  const candidate = policy as Partial<PaymasterPolicy>;
  if (typeof candidate.maxGasLimitPerTx !== 'bigint' || candidate.maxGasLimitPerTx <= 0n) {
    return 'maxGasLimitPerTx must be a positive bigint';
  }
  if (typeof candidate.dailyAgentGasCapWei !== 'bigint' || candidate.dailyAgentGasCapWei < 0n) {
    return 'dailyAgentGasCapWei must be a non-negative bigint';
  }
  if (!Array.isArray(candidate.allowedTokens) || candidate.allowedTokens.some((token) => !isValidPolicyAddress(token))) {
    return 'allowedTokens must contain valid non-zero addresses';
  }
  for (const [label, agents] of [
    ['whitelistedAgents', candidate.whitelistedAgents],
    ['blacklistedAgents', candidate.blacklistedAgents],
  ] as const) {
    if (agents !== undefined && (!Array.isArray(agents) || agents.some((agent) => !isValidPolicyAddress(agent)))) {
      return `${label} must contain valid non-zero addresses`;
    }
  }
  return null;
}
