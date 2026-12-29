import type { PaymentProofRecord } from '../types/proof.js';
import { KITE_CHAINS } from '../types/kite.js';
import { isProofTimestamp } from './proof-schema.js';

export interface AuditAnomalyResult {
  hasAnomaly: boolean;
  code:
    | 'REPLAYED_NONCE'
    | 'ABNORMAL_FREQUENCY'
    | 'EXCESSIVE_FAIL_RATIO'
    | 'TIMESTAMP_OUT_OF_BOUNDS'
    | 'STATUS_INVARIANT_VIOLATION'
    | 'NONE';
  severity: 'CRITICAL' | 'WARNING' | 'INFO';
  description: string;
}

export interface ReceiptAuditorStats {
  totalAnalyzed: number;
  settledCount: number;
  simulatedCount: number;
  failureCount: number;
  uniquePayers: number;
  uniqueEndpoints: number;
  anomaliesDetected: number;
}

export class ReceiptAnomalyAuditor {
  private seenNonces: Map<string, string> = new Map(); // network/token/authorizer/nonce -> proofId

  /**
   * Audits an individual proof record for transaction anomalies, nonces reuse, and expiration.
   */
  public auditSingle(proof: PaymentProofRecord): AuditAnomalyResult {
    // 非法或未来记录不占用 nonce，避免污染之后的正常审计；保持既有诊断优先级。
    const proofTime = Date.parse(proof.timestamp);
    const now = Date.now();
    const validTime = isProofTimestamp(proof.timestamp) && proofTime - now <= 5 * 60 * 1000;
    // 1. Check Replay Attack / Nonce Duplication
    const nonce = proof.eip3009Details?.nonce;
    let nonceScopeToRecord: string | null = null;
    if (validTime && nonce && nonce !== '0x0') {
      // "testnet" and "eip155:2368" name the same chain, so they share one scope.
      const chainId = Object.hasOwn(KITE_CHAINS, proof.network) ? KITE_CHAINS[proof.network].network : proof.network;
      const nonceScope = [chainId, proof.tokenAddress, proof.eip3009Details?.from || proof.payerAddress, nonce]
        .map((part) => part.toLowerCase()).join(':');
      const existingProofId = this.seenNonces.get(nonceScope);
      if (existingProofId && existingProofId !== proof.id) {
        return {
          hasAnomaly: true,
          code: 'REPLAYED_NONCE',
          severity: 'CRITICAL',
          description: `Nonce collision detected! Nonce ${nonce.slice(0, 10)}... was already authorized in record ${existingProofId}. Potential replay attack.`,
        };
      }
      // 违反状态不变量的记录不应占用 nonce，避免污染之后的正常审计。
      nonceScopeToRecord = nonceScope;
    }

    // 2. Status invariant checks. Checked before the timestamp warning so a
    // critical breach is never hidden behind it.
    if (proof.status === 'settled' && !proof.txHash) {
      return {
        hasAnomaly: true,
        code: 'STATUS_INVARIANT_VIOLATION',
        severity: 'CRITICAL',
        description: 'Protocol violation: a settled receipt must include its on-chain transaction hash.',
      };
    }
    if (proof.status === 'aborted_502' && proof.txHash) {
      return {
        hasAnomaly: true,
        code: 'STATUS_INVARIANT_VIOLATION',
        severity: 'CRITICAL',
        description: `Protocol violation: 502 aborted request contains an on-chain transaction hash: ${proof.txHash}. Zero-deduction invariant violated.`,
      };
    }
    if ((proof.status === 'simulated' || proof.status === 'expired_sig') && proof.txHash) {
      return {
        hasAnomaly: true,
        code: 'STATUS_INVARIANT_VIOLATION',
        severity: 'CRITICAL',
        description: `Protocol violation: ${proof.status} receipt cannot contain an on-chain transaction hash: ${proof.txHash}.`,
      };
    }

    // 3. Timestamp sanity check (cannot be > 5 minutes in future)
    if (!validTime) {
      return {
        hasAnomaly: true,
        code: 'TIMESTAMP_OUT_OF_BOUNDS',
        severity: 'WARNING',
        description: 'Proof record timestamp is invalid or too far ahead of the local clock.',
      };
    }

    if (nonceScopeToRecord) this.seenNonces.set(nonceScopeToRecord, proof.id);

    return {
      hasAnomaly: false,
      code: 'NONE',
      severity: 'INFO',
      description: 'Proof verified without anomalies.',
    };
  }

  /**
   * Performs aggregated batch analysis across multiple proof logs.
   */
  public auditBatch(proofs: PaymentProofRecord[]): {
    stats: ReceiptAuditorStats;
    anomalies: Array<{ proofId: string; result: AuditAnomalyResult }>;
  } {
    this.seenNonces.clear();
    const anomalies: Array<{ proofId: string; result: AuditAnomalyResult }> = [];
    const payers = new Set<string>();
    const endpoints = new Set<string>();
    let settled = 0;
    let simulated = 0;
    let failed = 0;

    for (const p of proofs) {
      payers.add(p.payerAddress.toLowerCase());
      endpoints.add(`${p.httpMethod} ${p.endpointPath}`);

      if (p.status === 'settled') {
        settled++;
      } else if (p.status === 'simulated') {
        simulated++;
      } else {
        failed++;
      }
    }

    // Audit oldest first, so a reused nonce is reported on the later record and
    // points back to the one that used it first. The proof log is stored newest
    // first, which used to flag the original record as the replay instead.
    const time = (p: PaymentProofRecord) => {
      const t = Date.parse(p.timestamp);
      return Number.isFinite(t) ? t : Number.POSITIVE_INFINITY;
    };
    const chronological = proofs.map((p, index) => ({ p, index })).sort((a, b) => time(a.p) - time(b.p) || b.index - a.index); // ties: later in a newest-first list is older
    const results = new Map<number, AuditAnomalyResult>();
    for (const { p, index } of chronological) {
      const res = this.auditSingle(p);
      if (res.hasAnomaly) results.set(index, res);
    }
    // Reported in the caller's order, so they line up with the list on screen.
    proofs.forEach((p, index) => {
      const result = results.get(index);
      if (result) anomalies.push({ proofId: p.id, result });
    });

    return {
      stats: {
        totalAnalyzed: proofs.length,
        settledCount: settled,
        simulatedCount: simulated,
        failureCount: failed,
        uniquePayers: payers.size,
        uniqueEndpoints: endpoints.size,
        anomaliesDetected: anomalies.length,
      },
      anomalies,
    };
  }
}

/** One line for the auditor banner: how many records were flagged and how badly. */
export function summarizeAnomalies(anomalies: ReadonlyArray<{ result: AuditAnomalyResult }>): string {
  if (anomalies.length === 0) return 'No anomalies detected in stored receipts';
  const critical = anomalies.filter((a) => a.result.severity === 'CRITICAL').length;
  const warning = anomalies.length - critical;
  const parts = [
    critical ? `${critical} critical` : '',
    warning ? `${warning} warning${warning === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  const records = `${anomalies.length} record${anomalies.length === 1 ? '' : 's'} flagged`;
  return `${records} (${parts.join(', ')}). Each flagged record is marked below.`;
}
