import type { X402AcceptOption } from '../types/x402.js';
import { KITE_CHAINS } from '../types/kite.js';
import { isAddress } from 'viem';

export interface SecurityPolicyViolation {
  code:
    | 'UNTRUSTED_RECIPIENT'
    | 'UNSUPPORTED_SCHEME'
    | 'AMOUNT_EXCEEDS_CAP'
    | 'INVALID_AMOUNT'
    | 'UNSUPPORTED_NETWORK'
    | 'INVALID_ASSET_CONTRACT'
    | 'MALFORMED_RECIPIENT_ADDRESS'
    | 'TOKEN_DOMAIN_MISMATCH'
    | 'SUSPICIOUS_HIGH_TIMEOUT';
  severity: 'CRITICAL' | 'HIGH' | 'WARNING';
  message: string;
}

export interface SecurityAuditVerdict {
  isSafe: boolean;
  violations: SecurityPolicyViolation[];
  riskScore: number; // 0 (safest) to 100 (dangerous)
  summary: string;
}

export interface TargetGuardPolicy {
  maxAmountCapUnitsByNetwork: Record<string, bigint>;
  allowedNetworks: string[];
  allowedRecipients?: string[];
  blockedRecipients?: string[];
  maxTimeoutSeconds: number;
}

export const DEFAULT_GUARD_POLICY: TargetGuardPolicy = {
  maxAmountCapUnitsByNetwork: {
    'eip155:2368': 50_000_000_000_000_000_000n, // 50 pieUSD (18 decimals)
    'eip155:2366': 50_000_000n, // 50 USDC.e (6 decimals)
  },
  allowedNetworks: ['eip155:2368', 'eip155:2366'],
  maxTimeoutSeconds: 3600,
  blockedRecipients: [
    '0x0000000000000000000000000000000000000000',
    '0xdead000000000000000000000000000000000000',
  ],
};

/**
 * Validates an x402 challenge accept-term against client security policy before signing.
 * Prevents malicious or phishing x402 servers from draining agent balances.
 */
export function auditX402ChallengeTarget(
  accept: X402AcceptOption,
  policy: TargetGuardPolicy = DEFAULT_GUARD_POLICY
): SecurityAuditVerdict {
  const violations: SecurityPolicyViolation[] = [];
  let riskScore = 0;

  // 0. Only the exact EIP-3009 transfer scheme can be signed by this client.
  if (accept.scheme !== 'exact') {
    violations.push({
      code: 'UNSUPPORTED_SCHEME',
      severity: 'HIGH',
      message: `Unsupported payment scheme: ${String(accept.scheme)}. Only "exact" can be signed.`,
    });
    riskScore += 40;
  }

  // 1. Recipient Address Integrity
  if (!isAddress(accept.payTo)) {
    violations.push({
      code: 'MALFORMED_RECIPIENT_ADDRESS',
      severity: 'CRITICAL',
      message: `Target payTo address is not a valid checksummed EVM address: ${accept.payTo}`,
    });
    riskScore += 60;
  } else {
    const payToNormalized = accept.payTo.toLowerCase();
    if (policy.blockedRecipients?.some((b) => b.toLowerCase() === payToNormalized)) {
      violations.push({
        code: 'UNTRUSTED_RECIPIENT',
        severity: 'CRITICAL',
        message: `Recipient address is explicitly denylisted: ${accept.payTo}`,
      });
      riskScore += 80;
    }
    if (policy.allowedRecipients && !policy.allowedRecipients.some((a) => a.toLowerCase() === payToNormalized)) {
      violations.push({
        code: 'UNTRUSTED_RECIPIENT',
        severity: 'CRITICAL',
        message: `Recipient address is not in the allowed list: ${accept.payTo}`,
      });
      riskScore += 80;
    }
  }

  // 2. Network verification
  if (!policy.allowedNetworks.includes(accept.network)) {
    violations.push({
      code: 'UNSUPPORTED_NETWORK',
      severity: 'HIGH',
      message: `Payment requested for untrusted network: ${accept.network}. Allowed: ${policy.allowedNetworks.join(', ')}`,
    });
    riskScore += 40;
  }

  // 3. Asset contract check against known Kite chain configs.
  // Untrusted network names such as "constructor" must not resolve Object.prototype members.
  const kiteConfig = Object.hasOwn(KITE_CHAINS, accept.network) ? KITE_CHAINS[accept.network] : undefined;
  // 已知 Kite 网络缺少 asset 也必须拒绝，不能跳过官方代币合约校验。
  const asset = accept.asset;
  if (kiteConfig) {
    if (typeof asset !== 'string' || asset.toLowerCase() !== kiteConfig.assetAddress.toLowerCase()) {
      violations.push({
        code: 'INVALID_ASSET_CONTRACT',
        severity: 'HIGH',
        message: `Asset token contract mismatch. Expected official ${kiteConfig.assetSymbol} (${kiteConfig.assetAddress}), got: ${typeof asset === 'string' ? asset : 'missing or invalid asset'}`,
      });
      riskScore += 40;
    }
  }

  // 4. Amount Cap Inspection
  // Amount must be a canonical decimal integer string; BigInt() alone also accepts
  // signs, whitespace, hex literals and numbers, letting malformed challenges pass.
  if (typeof accept.amount !== 'string' || !/^(0|[1-9][0-9]*)$/.test(accept.amount)) {
    violations.push({
      code: 'INVALID_AMOUNT',
      severity: 'CRITICAL',
      message: `Invalid amount format specified in challenge: ${String(accept.amount)}`,
    });
    riskScore += 50;
  } else {
    try {
      const requestedUnits = BigInt(accept.amount);
      if (requestedUnits <= 0n) {
        violations.push({
          code: 'INVALID_AMOUNT',
          severity: 'CRITICAL',
          message: `Payment amount must be positive: ${accept.amount}`,
        });
        riskScore += 60;
      }
      const amountCap = policy.maxAmountCapUnitsByNetwork[accept.network];
      if (amountCap !== undefined && requestedUnits > amountCap) {
        violations.push({
          code: 'AMOUNT_EXCEEDS_CAP',
          severity: 'HIGH',
          message: `Requested payment amount (${accept.amount} units) exceeds maximum safety policy cap (${amountCap.toString()})`,
        });
        riskScore += 30;
      }
    } catch {
      violations.push({
        code: 'INVALID_AMOUNT',
        severity: 'CRITICAL',
        message: `Invalid amount format specified in challenge: ${String(accept.amount)}`,
      });
      riskScore += 50;
    }
  }

  // EIP-712 domain: the signer takes the token's domain name and version from
  // extra. If they differ from the token's own domain, the contract rejects
  // every authorization signed for this challenge. Omitted fields fall back
  // to the configured domain and are fine.
  if (kiteConfig && accept.extra !== undefined) {
    const expected = kiteConfig.eip712Domain;
    const extra = (accept.extra ?? {}) as { name?: unknown; version?: unknown };
    const mismatched = [
      extra.name !== undefined && extra.name !== expected.name ? `name ${JSON.stringify(extra.name)} (expected ${JSON.stringify(expected.name)})` : null,
      extra.version !== undefined && extra.version !== expected.version ? `version ${JSON.stringify(extra.version)} (expected ${JSON.stringify(expected.version)})` : null,
    ].filter((item): item is string => item !== null);
    if (typeof accept.extra !== 'object' || accept.extra === null || Array.isArray(accept.extra) || mismatched.length > 0) {
      violations.push({
        code: 'TOKEN_DOMAIN_MISMATCH',
        severity: 'HIGH',
        message: `EIP-712 domain in the challenge does not match ${kiteConfig.assetSymbol}: ${mismatched.join(', ') || 'extra must be an object'}. Signatures for it would be rejected by the token contract.`,
      });
      riskScore += 40;
    }
  }

  // 5. Timeout inspection
  if (accept.maxTimeoutSeconds && accept.maxTimeoutSeconds > policy.maxTimeoutSeconds) {
    violations.push({
      code: 'SUSPICIOUS_HIGH_TIMEOUT',
      severity: 'WARNING',
      message: `Payment challenge specifies abnormally high timeout: ${accept.maxTimeoutSeconds}s (Max recommended: ${policy.maxTimeoutSeconds}s)`,
    });
    riskScore += 15;
  }

  const boundedRisk = Math.min(100, riskScore);
  const isSafe = violations.filter((v) => v.severity === 'CRITICAL' || v.severity === 'HIGH').length === 0;

  return {
    isSafe,
    violations,
    riskScore: boundedRisk,
    summary: isSafe
      ? `Audit Passed: Verified recipient, token contract and EIP-712 domain on ${kiteConfig?.name || accept.network}`
      : `Audit Failed: ${violations.length} safety violation(s) detected. Signer should abort.`,
  };
}

/** Reject unsafe or locally fabricated challenges before any wallet signs them. */
export function assertSafeSigningTarget(
  accept: X402AcceptOption,
  expectedRecipient: string,
  expectedNetwork: string,
  signerType: 'injected' | 'sandbox',
  _challengeSource: 'server' | 'fallback'
): SecurityAuditVerdict {
  if (signerType === 'injected') {
    throw new Error('Browser wallet cannot sign a simulated payment challenge');
  }
  if (accept.network !== expectedNetwork) {
    throw new Error(`Challenge network ${accept.network} does not match selected service ${expectedNetwork}`);
  }
  const verdict = auditX402ChallengeTarget(accept, {
    ...DEFAULT_GUARD_POLICY,
    allowedRecipients: [expectedRecipient],
  });
  if (!verdict.isSafe) {
    throw new Error(verdict.violations.map((v) => v.message).join('; '));
  }
  return verdict;
}
