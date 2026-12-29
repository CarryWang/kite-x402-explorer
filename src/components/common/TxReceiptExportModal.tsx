import React from 'react';
import { buildVerifiableReceipt, validateReceiptEvidence } from '../../lib/receipt-exporter.js';
import { redactProof } from '../../lib/proof-privacy.js';
import type { PaymentProofRecord } from '../../types/proof.js';

export interface TxReceiptExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: PaymentProofRecord[];
}

export function buildReceiptExportJson(items: PaymentProofRecord[]): string {
  return JSON.stringify({
    exportedAt: new Date().toISOString(),
    count: items.length,
    receipts: items.map(buildVerifiableReceipt),
  }, null, 2);
}

const csvHeaders = ['serviceName', 'network', 'tokenSymbol', 'amountRaw', 'status',
  'txHash', 'payerAddress', 'payToAddress', 'timestamp', 'source'] as const;

function csvCell(value: string): string {
  // A quoted CSV field can still execute as a formula in spreadsheet software.
  const safe = /^[\s\x00-\x1f]*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function serializeReceiptsCsv(items: PaymentProofRecord[]): string {
  const rows = items.map((item) => {
    const source = validateReceiptEvidence(item);
    const evidence = { ...redactProof(item), source };
    return csvHeaders.map((key) => csvCell(String(evidence[key] ?? ''))).join(',');
  });
  return [csvHeaders.join(','), ...rows].join('\r\n') + '\r\n';
}

function download(text: string, mime: string, extension: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `kite-x402-receipts-${Date.now()}.${extension}`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

export const TxReceiptExportModal: React.FC<TxReceiptExportModalProps> = ({ isOpen, onClose, items }) => {
  const [exportError, setExportError] = React.useState<string | null>(null);
  if (!isOpen) return null;
  const handleDownload = (serialize: () => string, mime: string, extension: string) => {
    setExportError(null);
    try {
      download(serialize(), mime, extension);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Receipt export failed.');
    }
  };

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="receipt-export-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="w-full max-w-md rounded-xl border border-neutral-800 bg-neutral-900 p-6">
        <h3 id="receipt-export-title">Export Local Payment Records</h3>
        <p>{items.length} records selected. Verify reported settlements independently.</p>
        {exportError && <p role="alert">{exportError}</p>}
        <div className="mt-6 flex flex-col space-y-3">
          <button disabled={items.length === 0} onClick={() => handleDownload(() => buildReceiptExportJson(items), 'application/json', 'json')}>
            Download x402 Receipts (.json)
          </button>
          <button disabled={items.length === 0} onClick={() => handleDownload(() => serializeReceiptsCsv(items), 'text/csv;charset=utf-8', 'csv')}>
            Download CSV (.csv)
          </button>
        </div>
        <button onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
};

export default TxReceiptExportModal;
