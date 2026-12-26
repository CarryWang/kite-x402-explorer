import React, { useId } from 'react';
import { baseUrlProblem } from '../../lib/base-url.js';

interface BaseUrlFieldProps {
  value: string | undefined;
  required: boolean;
  onChange: (text: string) => void;
}

/** Input for the deployed service's public origin (base_url). */
export const BaseUrlField: React.FC<BaseUrlFieldProps> = ({ value, required, onChange }) => {
  const id = useId();
  const text = value ?? '';
  const problem = baseUrlProblem(text);
  const missing = required && text === '';
  const invalid = Boolean(problem || missing);
  // 重新聚焦输入时仍能读到对应的校验原因。
  const messageId = `${id}-validation`;
  return (
    <div style={{ marginBottom: '1rem' }}>
      <label htmlFor={id} style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
        BASE URL{required ? ' * (required unless status is draft)' : ' (optional for drafts)'}
      </label>
      <input
        id={id}
        type="text"
        aria-label="Service base URL"
        aria-invalid={invalid}
        aria-describedby={invalid ? messageId : undefined}
        required={required}
        value={text}
        onChange={(e) => onChange(e.target.value)}
        placeholder="https://my-service.example.com"
        style={{
          width: '100%',
          padding: '0.5rem 0.75rem',
          background: 'var(--bg-secondary)',
          border: `1px solid ${invalid ? 'var(--accent-rose)' : 'var(--border-glass)'}`,
          borderRadius: 'var(--radius-sm)',
          color: 'var(--text-code)',
          fontFamily: 'var(--font-mono)',
          fontSize: '0.82rem',
        }}
      />
      {problem && (
        <div id={messageId} role="alert" style={{ fontSize: '0.7rem', color: 'var(--accent-rose)', marginTop: '0.2rem' }}>
          {problem}
        </div>
      )}
      {!problem && missing && (
        <div id={messageId} style={{ fontSize: '0.7rem', color: 'var(--accent-amber)', marginTop: '0.2rem' }}>
          The registry rejects a testnet or live service without the public https origin it is deployed at.
        </div>
      )}
    </div>
  );
};
