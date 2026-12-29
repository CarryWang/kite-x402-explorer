import React, { useEffect, useRef, useState } from 'react';

export interface BlockHeaderData {
  number: number;
  hash: string;
  parentHash: string;
  stateRoot: string;
  receiptsRoot: string;
  extraDataHex: string;
}

export interface ClipboardWriter {
  writeText?: (text: string) => Promise<void> | void;
}

/** Copies text and reports whether the browser accepted the write. */
export async function copyBlockHeaderValue(
  value: string,
  clipboard: ClipboardWriter | undefined =
    (globalThis.navigator as { clipboard?: ClipboardWriter } | undefined)?.clipboard,
): Promise<boolean> {
  if (!clipboard || typeof clipboard.writeText !== 'function') return false;
  try {
    await clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

interface BlockHeaderDecoderProps {
  header?: BlockHeaderData;
}

export const BlockHeaderDecoder: React.FC<BlockHeaderDecoderProps> = ({ header }) => {
  const [copyFeedback, setCopyFeedback] = useState<{ field: string; status: 'copied' | 'failed' } | null>(null);
  const requestId = useRef(0);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    requestId.current++;
    if (resetTimer.current) clearTimeout(resetTimer.current);
  }, []);

  if (!header) {
    return (
      <div className="rounded-xl border border-neutral-800 bg-neutral-900/40 p-4 text-xs text-neutral-500 italic">
        No block header selected for decoding.
      </div>
    );
  }

  const handleCopy = async (field: string, value: string) => {
    const currentRequest = ++requestId.current;
    if (resetTimer.current) clearTimeout(resetTimer.current);
    const copied = await copyBlockHeaderValue(value);
    if (requestId.current !== currentRequest) return;
    setCopyFeedback({ field, status: copied ? 'copied' : 'failed' });
    resetTimer.current = setTimeout(() => {
      setCopyFeedback((current) => (current?.field === field ? null : current));
    }, copied ? 2000 : 4000);
  };

  const fields = [
    { label: 'Block Number', value: `#${header.number}` },
    { label: 'Block Hash', value: header.hash },
    { label: 'Parent Hash', value: header.parentHash },
    { label: 'State Root', value: header.stateRoot },
    { label: 'Receipts Root', value: header.receiptsRoot },
    { label: 'Extra Data (Hex)', value: header.extraDataHex },
  ];

  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-5 backdrop-blur-md">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-3">Decoded Block Header</h3>
      <div className="space-y-2">
        {fields.map(({ label, value }) => {
          const feedback = copyFeedback?.field === label ? copyFeedback.status : null;
          return (
            <div key={label} className="flex items-center justify-between rounded-lg bg-neutral-800/40 p-2 text-xs">
              <span className="text-neutral-400 font-medium">{label}</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-neutral-200 truncate max-w-[240px]">{value}</span>
                <button
                  type="button"
                  onClick={() => void handleCopy(label, value)}
                  className="text-[11px] text-cyan-400 hover:text-cyan-300"
                  title={feedback === 'failed' ? 'Clipboard access failed. Select the value and copy it manually.' : undefined}
                >
                  <span aria-live="polite">
                    {feedback === 'copied' ? 'Copied' : feedback === 'failed' ? 'Copy failed' : 'Copy'}
                  </span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default BlockHeaderDecoder;
