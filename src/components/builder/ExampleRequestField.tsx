import React, { useEffect, useId, useState } from 'react';
import {
  formatExampleRequest,
  parseExampleRequestInput,
  type ExampleRequest,
} from '../../lib/example-request.js';

interface ExampleRequestFieldProps {
  value: ExampleRequest | undefined;
  required: boolean;
  onChange: (value: ExampleRequest | undefined) => void;
}

/**
 * JSON editor for one endpoint's example_request. The text is kept locally so
 * half-typed JSON is not lost; the manifest only changes when the text parses.
 */
export const ExampleRequestField: React.FC<ExampleRequestFieldProps> = ({ value, required, onChange }) => {
  const id = useId();
  const [text, setText] = useState(() => formatExampleRequest(value));
  const parsed = parseExampleRequestInput(text);

  // Follow outside changes (template switch, endpoint removed) unless they are what the text already says.
  useEffect(() => {
    const current = parseExampleRequestInput(text);
    if (!current.ok || JSON.stringify(current.value) !== JSON.stringify(value)) {
      setText(formatExampleRequest(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const missing = required && value === undefined;
  const invalid = !parsed.ok || missing;
  // 每个端点的错误说明只关联到本端点的编辑框。
  const messageId = `${id}-validation`;
  return (
    <div style={{ marginTop: '0.4rem' }}>
      <label htmlFor={id} style={{ display: 'block', fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: '0.2rem', fontWeight: 600 }}>
        EXAMPLE REQUEST (JSON){required ? ' · required unless status is draft' : ' · optional'}
      </label>
      <textarea
        id={id}
        aria-label="Example request JSON"
        aria-invalid={invalid}
        aria-describedby={invalid ? messageId : undefined}
        required={required}
        value={text}
        rows={3}
        spellCheck={false}
        placeholder='{"query": {"q": "kite"}}'
        onChange={(e) => {
          setText(e.target.value);
          const next = parseExampleRequestInput(e.target.value);
          if (next.ok) onChange(next.value);
        }}
        style={{
          width: '100%',
          background: 'var(--bg-card)',
          border: `1px solid ${invalid ? 'var(--accent-rose)' : 'var(--border-glass)'}`,
          color: 'var(--text-primary)',
          fontFamily: 'var(--font-mono)',
          fontSize: '0.75rem',
          borderRadius: 'var(--radius-sm)',
          padding: '4px 8px',
          resize: 'vertical',
        }}
      />
      {!parsed.ok && (
        <div id={messageId} role="alert" style={{ fontSize: '0.7rem', color: 'var(--accent-rose)' }}>
          {parsed.error}; the manifest keeps the last valid example.
        </div>
      )}
      {parsed.ok && missing && (
        <div id={messageId} style={{ fontSize: '0.7rem', color: 'var(--accent-amber)' }}>
          The registry CI rejects a testnet or live service whose endpoint has no example_request.
        </div>
      )}
    </div>
  );
};
