import React from 'react';
import type { ServiceEndpoint } from '../../types/service.js';

type ExampleRequest = NonNullable<ServiceEndpoint['example_request']>;

/** Shows a value from the manifest as written: strings as is, everything else as JSON. */
export function formatExampleValue(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value) ?? String(value);
}

const ValueTable: React.FC<{ title: string; keyLabel: string; entries: [string, unknown][] }> = ({ title, keyLabel, entries }) => (
  <div style={{ marginBottom: '1rem' }}>
    <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, marginBottom: '0.35rem' }}>
      {title}
    </div>
    <div style={{ background: '#07090e', borderRadius: '4px', border: '1px solid var(--border-glass)', overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem', textAlign: 'left' }}>
        <thead>
          <tr style={{ borderBottom: '1px solid var(--border-glass)', color: 'var(--text-muted)' }}>
            <th style={{ padding: '6px 12px' }}>{keyLabel}</th>
            <th style={{ padding: '6px 12px' }}>Example Value</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([k, v]) => (
            <tr key={k} style={{ borderBottom: '1px solid rgba(255,255,255,0.03)' }}>
              <td style={{ padding: '6px 12px', fontFamily: 'var(--font-mono)', color: 'var(--accent-cyan)' }}>{k}</td>
              {/* 保留示例值中需要原样读取的连续空格与换行。 */}
              <td style={{ padding: '6px 12px', fontFamily: 'var(--font-mono)', color: 'var(--text-code)', whiteSpace: 'pre-wrap' }}>{formatExampleValue(v)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </div>
);

/**
 * The endpoint's example_request: query parameters, headers and body. The
 * registry describes it as a request known to succeed, so every part a buyer
 * has to send is shown.
 */
export const ExampleRequestDetails: React.FC<{ example: ExampleRequest | undefined }> = ({ example }) => {
  if (!example) return null;
  const query = Object.entries(example.query ?? {});
  const headers = Object.entries(example.headers ?? {});
  return (
    <>
      {query.length > 0 && <ValueTable title="QUERY PARAMETERS" keyLabel="Param" entries={query} />}
      {headers.length > 0 && <ValueTable title="REQUEST HEADERS" keyLabel="Header" entries={headers} />}
      {example.body !== undefined && (
        <div style={{ marginBottom: '1rem' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, marginBottom: '0.35rem' }}>
            REQUEST BODY (JSON)
          </div>
          <pre className="code-block" style={{ margin: 0, fontSize: '0.8rem' }}>
            {JSON.stringify(example.body, null, 2)}
          </pre>
        </div>
      )}
    </>
  );
};
