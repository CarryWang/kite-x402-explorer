import React, { useId, useState } from 'react';
import { FileUp } from 'lucide-react';
import type { ServiceManifest } from '../../types/service.js';
import { MAX_MANIFEST_BYTES, readManifestText } from '../../lib/load-manifest.js';

interface LoadManifestPanelProps {
  /** Returns false when the author keeps the current draft instead. */
  onLoad: (manifest: ServiceManifest) => boolean;
}

/**
 * Opens an existing service.yaml in the builder. The text is checked with the
 * same parser and rules as the directory; a file that does not pass stays in
 * the text box with its problems listed, and the current draft is untouched.
 */
export const LoadManifestPanel: React.FC<LoadManifestPanelProps> = ({ onLoad }) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [problems, setProblems] = useState<string[]>([]);
  const [loadedName, setLoadedName] = useState<string | null>(null);

  const load = (raw: string) => {
    setLoadedName(null);
    const result = readManifestText(raw);
    if (!result.ok) {
      setProblems(result.problems);
      return;
    }
    setProblems([]);
    if (!onLoad(result.manifest)) return;
    setText('');
    setOpen(false);
    setLoadedName(result.manifest.name);
  };

  const handleFile = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    setLoadedName(null);
    if (file.size > MAX_MANIFEST_BYTES) {
      setProblems([`${file.name} is larger than ${MAX_MANIFEST_BYTES / 1024} KiB, the most the directory reads per manifest.`]);
    } else {
      try {
        const raw = await file.text();
        setText(raw);
        load(raw);
      } catch {
        setProblems([`Could not read ${file.name}.`]);
      }
    }
    // Lets the same file be chosen again after it was fixed on disk.
    input.value = '';
  };

  return (
    <div style={{ marginBottom: '1.5rem' }}>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <button
          type="button"
          className="btn btn-secondary"
          aria-expanded={open}
          aria-controls={`${id}-panel`}
          onClick={() => setOpen(!open)}
          style={{ fontSize: '0.8rem', padding: '0.45rem 0.8rem' }}
        >
          <FileUp size={14} />
          <span>Load existing service.yaml</span>
        </button>
        <span role="status" style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
          {loadedName ? `Loaded ${loadedName}. YAML comments are not kept in the generated file.` : ''}
        </span>
      </div>

      {open && (
        <div id={`${id}-panel`} className="glass-card" style={{ padding: '1.25rem', marginTop: '0.75rem' }}>
          <label htmlFor={`${id}-file`} style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
            CHOOSE A FILE
          </label>
          <input
            id={`${id}-file`}
            type="file"
            accept=".yaml,.yml,.json"
            onChange={(e) => void handleFile(e.target)}
            style={{ fontSize: '0.8rem', maxWidth: '100%', marginBottom: '0.9rem' }}
          />
          <label htmlFor={`${id}-text`} style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
            OR PASTE ITS CONTENT
          </label>
          <textarea
            id={`${id}-text`}
            value={text}
            rows={10}
            spellCheck={false}
            aria-invalid={problems.length > 0}
            aria-describedby={problems.length > 0 ? `${id}-problems` : undefined}
            onChange={(e) => setText(e.target.value)}
            style={{
              width: '100%',
              padding: '0.6rem 0.75rem',
              background: 'var(--bg-secondary)',
              border: `1px solid ${problems.length > 0 ? 'var(--accent-rose)' : 'var(--border-glass)'}`,
              borderRadius: 'var(--radius-sm)',
              color: 'var(--text-primary)',
              fontFamily: 'var(--font-mono)',
              fontSize: '0.78rem',
              resize: 'vertical',
            }}
          />
          {problems.length > 0 && (
            <div id={`${id}-problems`} role="alert" style={{ marginTop: '0.6rem', fontSize: '0.78rem', color: 'var(--accent-rose)' }}>
              <strong>Not loaded. Your current draft is unchanged.</strong>
              <ul style={{ margin: '0.3rem 0 0 1.1rem', overflowWrap: 'anywhere' }}>
                {problems.map((problem, i) => (
                  <li key={i} style={{ whiteSpace: 'pre-wrap' }}>{problem}</li>
                ))}
              </ul>
            </div>
          )}
          <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginTop: '0.75rem' }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={text.trim() === ''}
              onClick={() => load(text)}
              style={{ fontSize: '0.8rem', padding: '0.45rem 0.8rem' }}
            >
              Check and load
            </button>
            <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
              Replaces the current draft. The file stays in your browser.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
