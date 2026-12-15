import React from 'react';
import { baseUrlProblem } from '../../lib/base-url.js';

interface BaseUrlFieldProps {
  value: string | undefined;
  required: boolean;
  onChange: (text: string) => void;
}

/** Input for the deployed service's public origin (base_url). */
export const BaseUrlField: React.FC<BaseUrlFieldProps> = ({ value, required, onChange }) => {
  const text = value ?? '';
  const problem = baseUrlProblem(text);
  const missing = required && text === '';
  return (
    <div style={{ marginBottom: '1rem' }}>
      <label style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
        BASE URL{required ? ' * (required unless status is draft)' : ' (optional for drafts)'}
      </label>
      <input
        type="text"
        aria-label="Service base URL"
        value={text}
        onChange={(e) => onChange(e.target.value)}
        placeholder="https://my-service.example.com"
        style={{
          width: '100%',
          padding: '0.5rem 0.75rem',
          background: 'var(--bg-secondary)',
          border: `1px solid ${problem || missing ? 'var(--accent-rose)' : 'var(--border-glass)'}`,
          borderRadius: 'var(--radius-sm)',
          color: 'var(--text-code)',
          fontFamily: 'var(--font-mono)',
          fontSize: '0.82rem',
        }}
      />
      {problem && (
        <div role="alert" style={{ fontSize: '0.7rem', color: 'var(--accent-rose)', marginTop: '0.2rem' }}>
          {problem}
        </div>
      )}
      {!problem && missing && (
        <div style={{ fontSize: '0.7rem', color: 'var(--accent-amber)', marginTop: '0.2rem' }}>
          The registry rejects a testnet or live service without the public https origin it is deployed at.
        </div>
      )}
    </div>
  );
};
