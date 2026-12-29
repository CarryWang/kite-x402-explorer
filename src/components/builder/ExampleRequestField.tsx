import React, { useEffect, useState } from 'react';
import type { ServiceEndpoint } from '../../types/service.js';
import {
  formatExampleRequest,
  parseExampleRequestInput,
  type ExampleRequest,
} from '../../lib/example-request.js';

// The page draft retains the endpoint objects across view changes. Keep invalid
// text out of the manifest and let removed endpoints take their edits with them.
const unfinished = new WeakMap<ServiceEndpoint, string>();

interface ExampleRequestFieldProps {
  draftKey?: ServiceEndpoint;
  value: ExampleRequest | undefined;
  required: boolean;
  editorRef?: React.Ref<HTMLTextAreaElement>;
  onChange: (value: ExampleRequest | undefined) => void;
}

/**
 * JSON editor for one endpoint's example_request. The text is kept locally so
 * half-typed JSON is not lost; the manifest only changes when the text parses.
 */
export const ExampleRequestField: React.FC<ExampleRequestFieldProps> = ({ draftKey, value, required, onChange, editorRef }) => {
  const [text, setText] = useState(() => (draftKey && unfinished.get(draftKey)) ?? formatExampleRequest(value));
  const previousValue = React.useRef(value);
  const parsed = parseExampleRequestInput(text);

  // A path or price edit replaces the endpoint object while the row stays mounted.
  useEffect(() => {
    if (!draftKey) return;
    if (parsed.ok) unfinished.delete(draftKey);
    else unfinished.set(draftKey, text);
  }, [draftKey, text, parsed.ok]);

  // Follow outside changes (template switch, endpoint removed) unless they are what the text already says.
  useEffect(() => {
    if (previousValue.current === value) return;
    previousValue.current = value;
    const current = parseExampleRequestInput(text);
    if (!current.ok || JSON.stringify(current.value) !== JSON.stringify(value)) {
      setText(formatExampleRequest(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const missing = required && value === undefined;
  return (
    <div style={{ marginTop: '0.4rem' }}>
      <label style={{ display: 'block', fontSize: '0.7rem', color: 'var(--text-muted)', marginBottom: '0.2rem', fontWeight: 600 }}>
        EXAMPLE REQUEST (JSON){required ? ' · required unless status is draft' : ' · optional'}
      </label>
      <textarea
        ref={editorRef}
        aria-label="Example request JSON"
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
          border: `1px solid ${parsed.ok && !missing ? 'var(--border-glass)' : 'var(--accent-rose)'}`,
          color: 'var(--text-primary)',
          fontFamily: 'var(--font-mono)',
          fontSize: '0.75rem',
          borderRadius: 'var(--radius-sm)',
          padding: '4px 8px',
          resize: 'vertical',
        }}
      />
      {!parsed.ok && (
        <div role="alert" style={{ fontSize: '0.7rem', color: 'var(--accent-rose)' }}>
          {parsed.error}; the manifest keeps the last valid example.
        </div>
      )}
      {parsed.ok && missing && (
        <div style={{ fontSize: '0.7rem', color: 'var(--accent-amber)' }}>
          The registry CI rejects a testnet or live service whose endpoint has no example_request.
        </div>
      )}
    </div>
  );
};
