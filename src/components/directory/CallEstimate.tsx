import { useId, useState } from 'react';
import { estimateCalls } from '../../lib/call-estimate.js';

export function CallEstimate({ price, decimals }: { price: string; decimals: number }) {
  const [calls, setCalls] = useState('1000');
  const id = useId();
  const result = estimateCalls(price, decimals, calls);

  return (
    <div style={{ marginBottom: '1rem', fontSize: '0.85rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
        <label htmlFor={id}>Calls</label>
        <input
          id={id}
          type="text"
          inputMode="numeric"
          value={calls}
          onChange={event => setCalls(event.target.value)}
          aria-describedby={id + '-total'}
          aria-invalid={Boolean(result.error)}
          style={{ width: '13ch', padding: '0.4rem', background: 'var(--bg-primary)',
            border: '1px solid var(--border-glass)', borderRadius: 'var(--radius-md)',
            color: 'inherit', fontFamily: 'var(--font-mono)' }}
        />
        <output id={id + '-total'} htmlFor={id}
          style={{ overflowWrap: 'anywhere', color: result.error ? 'var(--accent-amber)' : 'var(--accent-cyan)' }}>
          {result.error ?? `Estimated total: $${result.usd}`}
        </output>
      </div>
      <small style={{ color: 'var(--text-secondary)' }}>Directory price only. Excludes network fees.</small>
    </div>
  );
}
