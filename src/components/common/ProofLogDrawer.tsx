import React, { useState, useEffect } from 'react';
import { ProofDateFilter, useProofDateFilter } from './ProofDateFilter.js';
import type { PaymentProofRecord, ProofStatus } from '../../types/proof.js';
import {
  getStoredProofs,
  deleteProof,
  clearAllProofs,
  subscribeToProofs,
  importProofs,
  MAX_STORED_PROOFS,
} from '../../services/proof-logger.js';
import {
  downloadReceiptAsJson,
  downloadBatchReceiptsAsJson,
  downloadBatchReceiptsAsCsv,
  copyReceiptJson,
  parseAndValidateReceipt,
  validateReceiptEvidence,
} from '../../lib/receipt-exporter.js';
import {
  X,
  ShieldCheck,
  ShieldAlert,
  Download,
  Upload,
  Copy,
  Trash2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Search,
  Check,
  AlertTriangle,
  History,
} from 'lucide-react';
import { KITE_CHAINS } from '../../types/kite.js';
import { ReceiptAnomalyAuditor, summarizeAnomalies } from '../../lib/receipt-auditor.js';

interface ProofLogDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

const statusFilters: Record<ProofStatus | 'all', string> = {
  all: 'All',
  settled: 'Settlement reported',
  simulated: 'Simulated',
  aborted_502: '502 Guarded',
  expired_sig: 'Expired',
  failed: 'Failed',
};

export function proofDetailsLabel(proof: Pick<PaymentProofRecord, 'serviceDisplayName' | 'httpMethod' | 'endpointPath'>): string {
  return `Details for ${proof.serviceDisplayName}: ${proof.httpMethod} ${proof.endpointPath}`;
}

export function proofStatusLabel(status: ProofStatus): string {
  switch (status) {
    case 'settled': return 'Settlement Reported';
    case 'simulated': return 'Simulated';
    case 'aborted_502': return '502 Abort Reported';
    case 'failed': return 'Failed';
    case 'expired_sig': return 'Expired Signature';
    default: return status;
  }
}

function EvidenceScope({ proof }: { proof: PaymentProofRecord }) {
  // Legacy storage can contain records that predate the import consistency checks.
  try {
    switch (validateReceiptEvidence(proof)) {
      case 'simulation':
        return <p><strong>Simulation.</strong> This describes a demo attempt. It provides no evidence of a transfer.</p>;
      case 'reported':
        return <p><strong>Reported by the receipt.</strong> The explorer has not verified the transaction or balances on-chain.</p>;
      case 'unverified':
        return <p><strong>Unverified source.</strong> This record cannot establish whether a payment was attempted or settled on-chain.</p>;
    }
  } catch {
    return <p role="alert">This stored record has inconsistent evidence. Do not rely on it to confirm payment.</p>;
  }
}

export const ProofLogDrawer: React.FC<ProofLogDrawerProps> = ({ isOpen, onClose }) => {
  const [proofs, setProofs] = useState<PaymentProofRecord[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const dateFilter = useProofDateFilter(isOpen);
  const [filterStatus, setFilterStatus] = useState<ProofStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [importStatus, setImportStatus] = useState<{ message: string; invalid: number } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const importErrorId = React.useId();
  const pendingRead = React.useRef<FileReader | null>(null);
  const [deletionError, setDeletionError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!importStatus || importStatus.invalid) return;
    const timer = setTimeout(() => setImportStatus(null), 6000);
    return () => clearTimeout(timer);
  }, [importStatus]);

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    // Keep the File, but reset the input so selecting it again fires change even after a read error.
    e.currentTarget.value = '';
    setImportStatus(null);
    setImportError(null);
    pendingRead.current?.abort();

    const reader = new FileReader();
    pendingRead.current = reader;
    reader.onloadend = () => {
      if (pendingRead.current === reader) pendingRead.current = null;
    };
    reader.onerror = () => setImportError('Could not read the receipt file. Check that it is accessible and select it again.');
    reader.onload = (event) => {
      try {
        const text = event.target?.result as string;
        const parsed = JSON.parse(text);
        const toImport: PaymentProofRecord[] = [];
        let firstIssue = '';
        const batch = Array.isArray(parsed) ? parsed : parsed?.receipts;
        const isBatch = Array.isArray(batch);
        const items: unknown[] = isBatch ? batch : [parsed];
        for (const [index, item] of items.entries()) {
          const res = parseAndValidateReceipt(item);
          if (res.valid && res.proofRecord) {
            toImport.push(res.proofRecord);
          } else if (!firstIssue) {
            firstIssue = (isBatch ? `Entry ${index + 1}. ` : '') + res.errors[0] + '.';
          }
        }

        if (toImport.length > 0) {
          const result = importProofs(toImport, count => window.confirm(
            `Only the ${MAX_STORED_PROOFS} newest records are kept. Importing will permanently remove ` +
            `${count} existing local proof record${count === 1 ? '' : 's'}. Cancel to export a backup first. Continue?`
          ));
          if (result.cancelled) {
            setImportStatus({ message: 'Import cancelled.', invalid: 0 });
            return;
          }
          if (result.error) {
            setImportError(result.error);
            return;
          }
          const invalid = items.length - toImport.length;
          // importProofs counts only unique new IDs as added or skipped by retention.
          const duplicates = toImport.length - result.added - result.skipped;
          const messages = [`Imported ${result.added} new proof record${result.added === 1 ? '' : 's'}.`];
          if (invalid) messages.push(`${invalid} invalid ${invalid === 1 ? 'entry' : 'entries'} skipped. ${firstIssue}`);
          if (duplicates) messages.push(`${duplicates} duplicate ID${duplicates === 1 ? '' : 's'} skipped.`);
          if (result.skipped) messages.push(`${result.skipped} older record(s) skipped: only the ${MAX_STORED_PROOFS} newest are kept.`);
          setImportStatus({ message: messages.join(' '), invalid });
        } else {
          setImportError(`Nothing imported. ${firstIssue || 'The receipt list is empty.'} Check the file and choose Import again.`);
        }
      } catch (error) {
        // JSON parser errors may contain fragments of the uploaded file.
        setImportError(error instanceof SyntaxError
          ? 'Invalid JSON. Check the file format and choose Import again.'
          : 'Could not process the receipt. Check the file and choose Import again.');
      }
    };
    reader.readAsText(file);
  };

  useEffect(() => {
    setProofs(getStoredProofs());
    const unsubscribe = subscribeToProofs((updated) => setProofs(updated));
    return unsubscribe;
  }, []);

  const auditor = React.useMemo(() => new ReceiptAnomalyAuditor(), []);
  const auditReport = React.useMemo(() => auditor.auditBatch(proofs), [proofs, auditor]);
  const anomalyById = React.useMemo(
    () => new Map(auditReport.anomalies.map((a) => [a.proofId, a.result])),
    [auditReport],
  );

  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const titleId = React.useId();
  const detailsIdPrefix = React.useId().replace(/:/g, '');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen) {
      setDeletionError(null);
      setImportError(null);
      setImportStatus(null);
    }
    if (!isOpen || !dialog) return;
    // 原生模态隔离背景焦点；清理同时覆盖关闭和StrictMode重挂载，不改日志状态。
    dialog.showModal();
    return () => {
      pendingRead.current?.abort();
      dialog.close();
    };
  }, [isOpen]);

  const handleClose = () => {
    // 元素移除前关闭，浏览器才会把焦点还给本次实际打开抽屉的按钮。
    dialogRef.current?.close();
    onClose();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDialogElement>) => {
    if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
      'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled])'
    )).filter((element) => element.getClientRects().length > 0);
    const first = controls[0];
    const last = controls[controls.length - 1];
    // 只循环可见控件，隐藏的文件选择器不参与；保留浏览器的组合键导航。
    if (event.shiftKey ? document.activeElement === first : document.activeElement === last) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  };

  if (!isOpen) return null;

  const q = searchQuery.trim().toLowerCase();
  const filteredProofs = proofs.filter((p) => {
    if (!dateFilter.matches(p.timestamp)) return false;
    if (filterStatus !== 'all' && p.status !== filterStatus) return false;
    if (q) {
      const matchName = p.serviceDisplayName.toLowerCase().includes(q) || p.serviceName.toLowerCase().includes(q);
      const matchPath = (p.httpMethod + ' ' + p.endpointPath).toLowerCase().includes(q);
      const matchTx = p.txHash ? p.txHash.toLowerCase().includes(q) : false;
      const matchPayer = p.payerAddress.toLowerCase().includes(q);
      const matchPayee = p.payToAddress.toLowerCase().includes(q);
      const matchReceiptId = p.id.toLowerCase() === q;
      return matchName || matchPath || matchTx || matchPayer || matchPayee || matchReceiptId;
    }
    return true;
  });

  const handleExport = async (action: () => void | Promise<void>) => {
    setExportError(null);
    try {
      await action();
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Receipt export failed.');
    }
  };

  const handleCopy = (proof: PaymentProofRecord) =>
    handleExport(async () => {
      if (!await copyReceiptJson(proof)) throw new Error('Could not copy the receipt to the clipboard.');
      setCopiedId(proof.id);
      setTimeout(() => setCopiedId(null), 2000);
    });

  const getStatusBadge = (status: ProofStatus) => {
    switch (status) {
      case 'settled':
        return <span className="badge badge-emerald">{proofStatusLabel(status)}</span>;
      case 'simulated':
        return <span className="badge badge-cyan">{proofStatusLabel(status)}</span>;
      case 'aborted_502':
        return <span className="badge badge-amber">{proofStatusLabel(status)}</span>;
      case 'failed':
      case 'expired_sig':
        return <span className="badge badge-rose">{proofStatusLabel(status)}</span>;
      default:
        return <span className="badge badge-cyan">{proofStatusLabel(status)}</span>;
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="proof-log-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={handleKeyDown}
      onCancel={(event) => {
        // A file input also fires a bubbling cancel event when its picker is
        // dismissed. Only Escape on the dialog itself closes the drawer.
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        handleClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(8px)',
        zIndex: 300,
        width: '100%',
        height: '100%',
        maxWidth: 'none',
        maxHeight: 'none',
        margin: 0,
        padding: 0,
        border: 0,
        color: 'inherit',
        justifyContent: 'flex-end',
      }}
      onClick={handleClose}
    >
      <div
        style={{
          width: '100%',
          maxWidth: '680px',
          height: '100%',
          background: 'var(--bg-card)',
          borderLeft: '1px solid var(--border-glass)',
          display: 'flex',
          flexDirection: 'column',
          boxShadow: 'var(--shadow-card)',
          overflowY: 'auto',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div
          style={{
            padding: '1rem clamp(0.75rem, 4vw, 1.5rem)',
            flexWrap: 'wrap',
            gap: '0.75rem',
            borderBottom: '1px solid var(--border-glass)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'var(--bg-secondary)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flex: '1 1 16rem' }}>
            <ShieldCheck size={20} color="var(--accent-cyan)" />
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <h3 id={titleId} style={{ fontSize: '1.1rem', fontWeight: 700 }}>Persistent Proof Logs</h3>
                <span
                  style={{
                    fontSize: '0.75rem',
                    padding: '2px 8px',
                    borderRadius: '12px',
                    background: 'rgba(0, 245, 255, 0.15)',
                    color: 'var(--accent-cyan)',
                    fontWeight: 700,
                  }}
                >
                  {proofs.length}
                </span>
              </div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                Reported payment records; verify settlement and balances independently
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap', marginLeft: 'auto' }}>
            <input
              type="file"
              ref={fileInputRef}
              onChange={handleImportFile}
              accept=".json"
              style={{ display: 'none' }}
            />
            <button
              className="btn btn-secondary"
              aria-describedby={importError ? importErrorId : undefined}
              onClick={() => fileInputRef.current?.click()}
              style={{ fontSize: '0.78rem', padding: '0.4rem 0.5rem' }}
              title="Import x402-receipt-v1.json proof file"
            >
              <Upload size={13} /> Import
            </button>
            {proofs.length > 0 && (
              <>
                <button
                  className="btn btn-secondary"
                  onClick={() => handleExport(() => downloadBatchReceiptsAsJson(proofs))}
                  style={{ fontSize: '0.78rem', padding: '0.4rem 0.5rem' }}
                  title="Export all records as a single JSON report"
                >
                  <Download size={13} /> Export All
                </button>
                <button
                  onClick={() => {
                    if (window.confirm('Are you sure you want to clear all proof history?')) {
                      setDeletionError(null);
                      clearAllProofs(() => setDeletionError('Could not clear proof history. Check browser storage and try again.'));
                    }
                  }}
                  style={{
                    background: 'transparent',
                    border: '1px solid rgba(244, 63, 94, 0.3)',
                    color: 'var(--accent-rose)',
                    borderRadius: 'var(--radius-sm)',
                    padding: '0.4rem 0.6rem',
                    cursor: 'pointer',
                    fontSize: '0.78rem',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                  title="Clear all stored proof records"
                >
                  <Trash2 size={13} />
                </button>
              </>
            )}
            <button
              type="button"
              aria-label="Close proof logs"
              onClick={handleClose}
              style={{
                background: 'var(--bg-tertiary)',
                border: '1px solid var(--border-glass)',
                color: 'var(--text-secondary)',
                borderRadius: '50%',
                width: '30px',
                height: '30px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Filter Controls */}
        <div
          style={{
            padding: '0.85rem 1.5rem',
            borderBottom: '1px solid var(--border-glass)',
            display: 'flex',
            flexDirection: 'column',
            gap: '0.75rem',
            background: 'rgba(0, 0, 0, 0.2)',
          }}
        >
          {deletionError && <p role="alert" style={{ color: 'var(--accent-rose)' }}>{deletionError}</p>}
          {exportError && <p role="alert" style={{ color: 'var(--accent-rose)' }}>{exportError}</p>}
          {importError && (
            <p id={importErrorId} role="alert" style={{ color: 'var(--accent-rose)' }}>
              {importError}
            </p>
          )}
          {importStatus && (
            <div
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.5rem',
                background: importStatus.invalid ? 'rgba(245, 158, 11, 0.1)' : 'rgba(16, 185, 129, 0.15)',
                border: '1px solid currentColor',
                borderRadius: 'var(--radius-sm)',
                padding: '0.45rem 0.75rem',
                fontSize: '0.78rem',
                color: importStatus.invalid ? 'var(--accent-amber)' : 'var(--accent-emerald)',
                fontWeight: 600,
              }}
            >
              {importStatus.invalid ? <AlertTriangle size={14} /> : <Check size={14} />}
              <span>{importStatus.message}</span>
            </div>
          )}
          {/* Anomaly Auditor Summary Bar */}
          {proofs.length > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                background:
                  auditReport.anomalies.length > 0
                    ? 'rgba(244, 63, 94, 0.1)'
                    : 'rgba(16, 185, 129, 0.1)',
                border:
                  auditReport.anomalies.length > 0
                    ? '1px solid rgba(244, 63, 94, 0.3)'
                    : '1px solid rgba(16, 185, 129, 0.3)',
                padding: '0.45rem 0.75rem',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.75rem',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                {auditReport.anomalies.length > 0 ? (
                  <ShieldAlert size={14} color="var(--accent-rose)" />
                ) : (
                  <ShieldCheck size={14} color="var(--accent-emerald)" />
                )}
                <span
                  style={{
                    color:
                      auditReport.anomalies.length > 0
                        ? 'var(--accent-rose)'
                        : 'var(--accent-emerald)',
                    fontWeight: 600,
                  }}
                >
                  Receipt Auditor:{' '}
                  {summarizeAnomalies(auditReport.anomalies)}
                </span>
              </div>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>
                Reported settlements {auditReport.stats.settledCount} | Simulations {auditReport.stats.simulatedCount} | Payers {auditReport.stats.uniquePayers}
              </div>
            </div>
          )}
          {/* Search bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-glass)',
              borderRadius: 'var(--radius-sm)',
              padding: '0.35rem 0.75rem',
              gap: '0.5rem',
            }}
          >
            <Search size={14} color="var(--text-muted)" />
            <input
              type="text"
              ref={searchInputRef}
              aria-label="Search proof logs"
              placeholder="Search by service, endpoint, tx hash, payer, payee, or full receipt ID"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-primary)',
                fontSize: '0.82rem',
                outline: 'none',
                width: '100%',
              }}
            />
            {searchQuery && (
              <button
                aria-label="Clear proof search"
                onClick={() => {
                  setSearchQuery('');
                  searchInputRef.current?.focus();
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--text-muted)',
                  cursor: 'pointer',
                }}
              >
                <X size={13} />
              </button>
            )}
          </div>

          <ProofDateFilter {...dateFilter} />

          {/* Status filter pills */}
          <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap', alignItems: 'center' }}>
            <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', fontWeight: 600 }}>STATUS:</span>
            {(Object.keys(statusFilters) as (keyof typeof statusFilters)[]).map((st) => (
              <button
                key={st}
                aria-pressed={filterStatus === st}
                onClick={() => setFilterStatus(st)}
                style={{
                  padding: '2px 8px',
                  borderRadius: 'var(--radius-sm)',
                  fontSize: '0.72rem',
                  border: filterStatus === st ? '1px solid var(--accent-cyan)' : '1px solid var(--border-glass)',
                  background: filterStatus === st ? 'rgba(0, 245, 255, 0.15)' : 'transparent',
                  color: filterStatus === st ? 'var(--accent-cyan)' : 'var(--text-muted)',
                  cursor: 'pointer',
                  fontWeight: filterStatus === st ? 600 : 400,
                }}
              >
                {statusFilters[st]}
              </button>
            ))}
            {proofs.length > 0 && (filterStatus !== 'all' || searchQuery !== '' || dateFilter.range.period !== 'all') && (
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: '0.78rem', padding: '0.4rem 0.75rem' }}
                onClick={() => {
                  setSearchQuery('');
                  setFilterStatus('all');
                  dateFilter.setRange({ period: 'all', from: '', to: '' });
                  searchInputRef.current?.focus();
                }}
              >
                Reset proof filters
              </button>
            )}
            {proofs.length > 0 && (filterStatus !== 'all' || q !== '' || dateFilter.active) && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={filteredProofs.length === 0}
                onClick={() => handleExport(() => downloadBatchReceiptsAsJson(filteredProofs))}
                style={{ marginLeft: 'auto', fontSize: '0.78rem', padding: '0.4rem 0.75rem' }}
                title="Export matching records as a single JSON report"
              >
                <Download size={13} /> Export Filtered ({filteredProofs.length})
              </button>
            )}
            {proofs.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={filteredProofs.length === 0}
                onClick={() => handleExport(() => downloadBatchReceiptsAsCsv(filteredProofs))}
                style={{ fontSize: '0.78rem', padding: '0.4rem 0.75rem' }}
                title="Download the receipts matching the current filters as CSV"
              >
                <Download size={13} /> Export CSV ({filteredProofs.length})
              </button>
            )}
          </div>
        </div>

        {/* Proof Records List */}
        <div style={{ flex: 1, minHeight: '10rem', overflowY: 'auto', padding: '1rem 1.5rem' }}>
          {filteredProofs.length === 0 ? (
            <div
              style={{
                textAlign: 'center',
                padding: '4rem 1rem',
                color: 'var(--text-muted)',
              }}
            >
              <History size={40} style={{ margin: '0 auto 1rem', opacity: 0.3 }} />
              <div style={{ fontSize: '1rem', color: 'var(--text-primary)', marginBottom: '0.5rem' }}>
                {proofs.length === 0 ? 'No Payment Proofs Found' : 'No proofs match these filters'}
              </div>
              {proofs.length === 0 && (
                <p style={{ fontSize: '0.82rem', maxWidth: '360px', margin: '0 auto' }}>
                  Run an interactive request in the x402 Playground to generate local payment records. Reported settlement is not independently verified here.
                </p>
              )}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {filteredProofs.map((proof, index) => {
                const isExpanded = expandedId === proof.id;
                const detailsPanelId = `${detailsIdPrefix}-proof-details-${index}`;
                const chainConfig = KITE_CHAINS[proof.network] || KITE_CHAINS['eip155:2368'];
                const anomaly = anomalyById.get(proof.id);

                return (
                  <div
                    key={proof.id}
                    style={{
                      background: 'var(--bg-secondary)',
                      border: anomaly
                        ? `1px solid ${anomaly.severity === 'CRITICAL' ? 'rgba(244, 63, 94, 0.5)' : 'rgba(245, 158, 11, 0.5)'}`
                        : '1px solid var(--border-glass)',
                      borderRadius: 'var(--radius-md)',
                      padding: '1rem',
                      transition: 'border-color 0.2s',
                    }}
                  >
                    {/* Item Top Row */}
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        cursor: 'pointer',
                      }}
                      onClick={() => setExpandedId(isExpanded ? null : proof.id)}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.2rem' }}>
                          <span style={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                            {proof.serviceDisplayName}
                          </span>
                          {getStatusBadge(proof.status)}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.78rem', fontFamily: 'var(--font-mono)' }}>
                          <span style={{ color: 'var(--accent-emerald)', fontWeight: 700 }}>
                            {proof.httpMethod}
                          </span>
                          <span style={{ color: 'var(--text-code)' }}>{proof.endpointPath}</span>
                        </div>
                        {anomaly && (
                          <div
                            role="note"
                            style={{
                              display: 'flex',
                              alignItems: 'flex-start',
                              gap: '0.35rem',
                              marginTop: '0.4rem',
                              fontSize: '0.72rem',
                              color: anomaly.severity === 'CRITICAL' ? 'var(--accent-rose)' : 'var(--accent-amber)',
                            }}
                          >
                            <ShieldAlert size={12} style={{ flexShrink: 0, marginTop: '0.1rem' }} />
                            <span>
                              {anomaly.severity === 'CRITICAL' ? 'Critical' : 'Warning'}: {anomaly.description}
                            </span>
                          </div>
                        )}
                      </div>

                      <div style={{ textAlign: 'right', display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <div>
                          <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                            {proof.amountFormatted}
                          </div>
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                            {new Date(proof.timestamp).toLocaleDateString()}<br />
                            {new Date(proof.timestamp).toLocaleTimeString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={proofDetailsLabel(proof)}
                          aria-expanded={isExpanded}
                          aria-controls={isExpanded ? detailsPanelId : undefined}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--text-muted)',
                            cursor: 'pointer',
                            padding: '4px',
                          }}
                        >
                          {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                        </button>
                      </div>
                    </div>

                    {/* Expandable Details */}
                    {isExpanded && (
                      <div
                        id={detailsPanelId}
                        style={{
                          marginTop: '1rem',
                          paddingTop: '1rem',
                          borderTop: '1px solid var(--border-glass)',
                          fontSize: '0.78rem',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.75rem',
                        }}
                      >
                        <EvidenceScope proof={proof} />
                        {proof.status === 'aborted_502' && proof.source !== 'simulation' && (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.5rem',
                              background: 'rgba(245, 158, 11, 0.1)',
                              border: '1px solid rgba(245, 158, 11, 0.3)',
                              padding: '0.5rem 0.75rem',
                              borderRadius: 'var(--radius-sm)',
                              color: 'var(--accent-amber)',
                            }}
                          >
                            <AlertTriangle size={15} />
                            <span>
                              This record reports an HTTP 502 abort. Check the facilitator and balances independently before concluding that no funds moved.
                            </span>
                          </div>
                        )}

                        {/* Tx Hash */}
                        {proof.txHash && (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              background: '#07090e',
                              padding: '0.5rem 0.75rem',
                              borderRadius: 'var(--radius-sm)',
                              fontFamily: 'var(--font-mono)',
                            }}
                          >
                            <div>
                              <span style={{ color: 'var(--text-muted)', marginRight: '6px' }}>Tx:</span>
                              <span style={{ color: 'var(--accent-cyan)' }}>
                                {proof.txHash.slice(0, 16)}...{proof.txHash.slice(-8)}
                              </span>
                            </div>
                            <a
                              href={`${chainConfig.explorerUrl}/tx/${proof.txHash}`}
                              target="_blank"
                              rel="noreferrer"
                              style={{
                                color: 'var(--accent-cyan)',
                                textDecoration: 'none',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '3px',
                                fontSize: '0.72rem',
                              }}
                            >
                              KiteScan <ExternalLink size={12} />
                            </a>
                          </div>
                        )}

                        {/* Crypto parameters */}
                        {proof.eip3009Details && (
                          <div
                            style={{
                              background: '#07090e',
                              borderRadius: 'var(--radius-sm)',
                              padding: '0.65rem',
                              fontFamily: 'var(--font-mono)',
                              fontSize: '0.72rem',
                              display: 'grid',
                              gridTemplateColumns: '1fr 1fr',
                              gap: '0.4rem',
                            }}
                          >
                            <div>
                              <span style={{ color: 'var(--text-muted)' }}>Payer: </span>
                              <span style={{ color: 'var(--text-secondary)' }}>
                                {proof.payerAddress.slice(0, 8)}...{proof.payerAddress.slice(-4)}
                              </span>
                            </div>
                            <div>
                              <span style={{ color: 'var(--text-muted)' }}>PayTo: </span>
                              <span style={{ color: 'var(--text-secondary)' }}>
                                {proof.payToAddress.slice(0, 8)}...{proof.payToAddress.slice(-4)}
                              </span>
                            </div>
                            <div>
                              <span style={{ color: 'var(--text-muted)' }}>Nonce: </span>
                              <span style={{ color: 'var(--accent-amber)' }}>
                                {proof.eip3009Details.nonce.slice(0, 10)}...
                              </span>
                            </div>
                            <div>
                              <span style={{ color: 'var(--text-muted)' }}>ValidBefore: </span>
                              <span style={{ color: 'var(--accent-emerald)' }}>
                                {proof.eip3009Details.validBefore}
                              </span>
                            </div>
                          </div>
                        )}

                        {/* Action buttons */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingTop: '0.4rem',
                          }}
                        >
                          <div style={{ display: 'flex', gap: '0.5rem' }}>
                            <button
                              className="btn btn-secondary"
                              onClick={() => handleExport(() => downloadReceiptAsJson(proof))}
                              style={{ fontSize: '0.75rem', padding: '0.35rem 0.65rem' }}
                            >
                              <Download size={12} /> JSON Receipt
                            </button>
                            <button
                              className="btn btn-secondary"
                              onClick={() => handleCopy(proof)}
                              style={{ fontSize: '0.75rem', padding: '0.35rem 0.65rem' }}
                            >
                              {copiedId === proof.id ? (
                                <>
                                  <Check size={12} color="var(--accent-emerald)" /> Copied!
                                </>
                              ) : (
                                <>
                                  <Copy size={12} /> Copy JSON
                                </>
                              )}
                            </button>
                          </div>

                          <button
                            onClick={() => {
                              setDeletionError(null);
                              deleteProof(proof.id, () => setDeletionError('Could not delete this proof. Check browser storage and try again.'));
                            }}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: 'var(--accent-rose)',
                              cursor: 'pointer',
                              fontSize: '0.75rem',
                              display: 'flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
};
