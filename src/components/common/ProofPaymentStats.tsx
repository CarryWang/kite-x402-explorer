import { formatPaymentTotal, paymentStats } from '../../lib/proof-stats.js';
import type { PaymentProofRecord } from '../../types/proof.js';

export function ProofPaymentStats({ records }: { records: PaymentProofRecord[] }) {
  const stats = paymentStats(records);
  return (
    <section aria-label="Payment statistics" style={{
      marginBottom: '1rem', padding: '0.75rem', border: '1px solid var(--border-glass)',
      borderRadius: 'var(--radius-sm)', fontSize: '0.8rem', overflowWrap: 'anywhere',
    }}>
      <strong>Payment statistics · {records.length} matching {records.length === 1 ? 'receipt' : 'receipts'}</strong>
      {(['reported', 'simulation'] as const).map(source => {
        const { attempts, successes, totals } = stats[source];
        if (!attempts) return null;
        const rate = (100 * successes / attempts).toFixed(1);
        return (
          <div key={source} style={{ marginTop: '0.5rem' }}>
            {source === 'reported' ? 'Reported settlement rate' : 'Simulation success rate'}{' '}
            <strong>{rate}%</strong> ({successes}/{attempts})
            {Array.from(totals, ([key, raw]) => (
              <div key={key} style={{ color: 'var(--accent-cyan)' }}>{formatPaymentTotal(key, raw)}</div>
            ))}
          </div>
        );
      })}
      {stats.excluded > 0 && <div>Excluded from rates and totals due to inconsistent evidence: {stats.excluded}</div>}
      {records.length > 0 && <div style={{ marginTop: '0.4rem', color: 'var(--text-muted)' }}>
        Totals include successful receipts only. Reported settlements are not verified on-chain.
      </div>}
    </section>
  );
}
