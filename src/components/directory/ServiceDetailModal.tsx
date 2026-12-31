import React, { useEffect, useId, useRef, useState } from 'react';
import type { ServiceManifest, ServiceEndpoint } from '../../types/service.js';
import { CallEstimate } from './CallEstimate.js';
import { ExampleRequestDetails } from './ExampleRequestDetails.js';
import type { ServiceHealthStatus } from '../../types/health.js';
import { X, Play, AlertTriangle, Activity, RefreshCw, CheckCircle2, ShieldCheck } from 'lucide-react';
import { CodeSnippetGenerator } from '../common/CodeSnippetGenerator.js';
import { ClipboardCopyButton } from '../builder/ClipboardCopyButton.js';
import { currentLatency } from '../../lib/health-evidence.js';
import { StatusBadge } from '../common/StatusBadge.js';
import { KITE_CHAINS } from '../../types/kite.js';
import { usdToAtomicUnits } from '../../lib/price-units.js';

interface ServiceDetailModalProps {
  service: ServiceManifest | null;
  health?: ServiceHealthStatus | null;
  onClose: () => void;
  onOpenPlayground: (service: ServiceManifest, endpoint?: ServiceEndpoint) => void;
  onRecheckHealth?: (service: ServiceManifest) => Promise<void>;
  /** A link that opens these details; absent for a builder draft, which exists only in this browser. */
  shareUrl?: string;
}

export const ServiceDetailModal: React.FC<ServiceDetailModalProps> = ({
  service,
  health,
  onClose,
  onOpenPlayground,
  onRecheckHealth,
  shareUrl,
}) => {
  const [selectedEndpointIndex, setSelectedEndpointIndex] = useState<number>(0);
  const [probing, setProbing] = useState(false);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const isOpen = service !== null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!isOpen || !dialog) return;
    // 原生模态隔离背景并管理Tab焦点；清理也覆盖StrictMode重挂载。
    dialog.showModal();
    closeButtonRef.current?.focus({ preventScroll: true });
    return () => dialog.close();
  }, [isOpen]);

  const handleClose = () => {
    // 先关闭仍在文档中的dialog，浏览器才能把焦点还给实际调用按钮。
    dialogRef.current?.close();
    onClose();
  };

  if (!service) return null;

  const currentEp = service.endpoints[selectedEndpointIndex] || service.endpoints[0];
  const isTestnet = service.network === 'eip155:2368';
  // 未探测的占位值不是观测证据；部分通过时两个检查项分别展示。
  const latency = currentLatency(health);
  const observed = latency !== null;
  const networkVerified = observed && health?.networkMatched === true;
  const facilitatorVerified = observed && health?.facilitatorReachable === true;
  const unverifiedColor = observed ? 'var(--accent-amber)' : 'var(--text-muted)';

  // Convert the USD price to the settlement token's integer units with exact string math,
  // using the token decimals from the chain config (pieUSD 18, USDC.e 6).
  const calculateTokenUnits = (usdStr: string) => {
    const chain = KITE_CHAINS[service.network];
    return (chain && usdToAtomicUnits(usdStr, chain.assetDecimals)) ?? 'unavailable';
  };

  const handleRecheck = async () => {
    if (onRecheckHealth) {
      setProbing(true);
      try {
        await onRecheckHealth(service);
      } finally {
        setProbing(false);
      }
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="service-detail-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
        const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
          'button, a[href], input, select, textarea, [tabindex]',
        )).filter(el => el.tabIndex >= 0 && !el.matches(':disabled') && el.getClientRects().length > 0);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.target === (event.shiftKey ? first : last)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        }
      }}
      onCancel={(event) => {
        event.preventDefault();
        handleClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.75)',
        backdropFilter: 'blur(8px)',
        zIndex: 200,
        width: '100%',
        height: '100%',
        maxWidth: 'none',
        maxHeight: 'none',
        margin: 0,
        border: 0,
        color: 'inherit',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 'clamp(0.5rem, 5vw - 0.5rem, 1.5rem)',
      }}
      onClick={handleClose}
    >
      <div
        className="glass-card"
        style={{
          width: '100%',
          maxWidth: '880px',
          maxHeight: '90vh',
          overflowY: 'auto',
          position: 'relative',
          padding: 'clamp(1rem, 5vw, 2rem)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close button */}
        <button
          type="button"
          ref={closeButtonRef}
          aria-label="Close service details"
          onClick={handleClose}
          style={{
            position: 'absolute',
            top: '1.5rem',
            right: '1.5rem',
            background: 'var(--bg-tertiary)',
            border: '1px solid var(--border-glass)',
            color: 'var(--text-secondary)',
            borderRadius: '50%',
            width: '32px',
            height: '32px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <X size={16} />
        </button>

        {/* Modal Title */}
        <div style={{ marginBottom: '1.5rem', overflowWrap: 'anywhere' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', paddingRight: '2rem', marginBottom: '0.5rem' }}>
            <h2 id={titleId} style={{ fontSize: '1.5rem', fontWeight: 700 }}>{service.display_name}</h2>
            <span className={`badge ${service.status === 'live' ? 'badge-purple' : 'badge-cyan'}`}>
              {service.status}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
              services/{service.name}/service.yaml
            </span>
            {shareUrl && <ClipboardCopyButton text={shareUrl} label="Copy link"
              style={{ fontSize: '0.75rem', padding: '0.25rem 0.6rem' }} />}
          </div>
          <p style={{ fontSize: '0.92rem', color: 'var(--text-secondary)', marginTop: '0.5rem', lineHeight: 1.5 }}>
            {service.description}
          </p>
          {!!service.tags?.length && (
            <ul aria-label="Search tags" style={{
              display: 'flex', flexWrap: 'wrap', gap: '0.4rem', listStyle: 'none',
              margin: '0.65rem 0 0', padding: 0,
            }}>
              {service.tags.map((tag, index) => (
                <li key={`${index}-${tag}`} style={{
                  color: 'var(--accent-cyan)', background: 'rgba(34, 211, 238, 0.09)',
                  borderRadius: '1rem', padding: '0.2rem 0.6rem', fontSize: '0.78rem',
                }}>
                  {tag}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Specs Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
            gap: '0.75rem',
            background: 'var(--bg-secondary)',
            padding: '1rem',
            borderRadius: 'var(--radius-md)',
            marginBottom: '1.25rem',
            border: '1px solid var(--border-glass)',
          }}
        >
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>NETWORK</div>
            <div style={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--accent-cyan)' }}>
              {isTestnet ? 'Kite Testnet (2368)' : 'Kite Mainnet (2366)'}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>PAYMENT ASSET</div>
            <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>
              {isTestnet ? 'pieUSD (18 dec)' : 'USDC.e (6 dec)'}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>PAY TO WALLET</div>
            <div
              style={{
                fontSize: '0.8rem',
                fontFamily: 'var(--font-mono)',
                color: 'var(--text-code)',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
              title={service.pay_to}
            >
              {service.pay_to.slice(0, 8)}...{service.pay_to.slice(-6)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>UPSTREAM API</div>
            <div style={{ fontSize: '0.85rem', fontWeight: 600 }}>{service.upstream.name}</div>
          </div>
        </div>

        {/* Live Health & Telemetry Card */}
        <div
          style={{
            background: 'rgba(0, 0, 0, 0.35)',
            border: '1px solid var(--border-glass)',
            borderRadius: 'var(--radius-md)',
            padding: '1rem',
            marginBottom: '1.5rem',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: '0.75rem',
              flexWrap: 'wrap',
              gap: '0.5rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <Activity size={16} color="var(--accent-cyan)" />
              <span style={{ fontSize: '0.82rem', fontWeight: 700 }}>
                Service health
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <StatusBadge health={health} />
              {Boolean(onRecheckHealth) && (
                <button
                  className="btn btn-secondary"
                  onClick={handleRecheck}
                  disabled={probing}
                  style={{
                    fontSize: '0.72rem',
                    padding: '2px 8px',
                    height: '24px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '4px',
                  }}
                  title="Request a new health check"
                >
                  <RefreshCw
                    size={12}
                    style={{ animation: probing ? 'spin 1s linear infinite' : 'none' }}
                  />
                  {probing ? 'Probing...' : 'Re-probe'}
                </button>
              )}
            </div>
          </div>

          <p role="status" style={{ fontSize: '0.8rem', lineHeight: 1.5, color: 'var(--text-secondary)', marginBottom: '0.75rem' }}>
            {health?.details ?? 'No current check is available.'}
            {health && health.status !== 'unprobed' && (
              <> · Last check <time dateTime={health.lastCheckedAt}>{new Date(health.lastCheckedAt).toLocaleString()}</time></>
            )}
          </p>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
              gap: '0.75rem',
              fontSize: '0.78rem',
            }}
          >
            <div style={{ background: 'var(--bg-secondary)', padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>CHECK TARGET</div>
              <div style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-code)', marginTop: '2px' }}>
                GET /healthz
              </div>
            </div>

            <div style={{ background: 'var(--bg-secondary)', padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>NETWORK INTEGRITY</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px', color: networkVerified ? 'var(--accent-emerald)' : unverifiedColor }}>
                {networkVerified ? <CheckCircle2 size={13} /> : <AlertTriangle size={13} />}
                <span>{service.network} · {networkVerified ? 'Verified' : 'Not verified'}</span>
              </div>
            </div>

            <div style={{ background: 'var(--bg-secondary)', padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>FACILITATOR LINK</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px', color: facilitatorVerified ? 'var(--accent-cyan)' : unverifiedColor }}>
                {facilitatorVerified ? <ShieldCheck size={13} /> : <AlertTriangle size={13} />}
                <span>{facilitatorVerified ? 'Reachable' : 'Not verified'}</span>
              </div>
            </div>

            <div style={{ background: 'var(--bg-secondary)', padding: '0.5rem 0.75rem', borderRadius: 'var(--radius-sm)' }}>
              <div style={{ color: 'var(--text-muted)', fontSize: '0.7rem' }}>ROUNDTRIP LATENCY</div>
              <div style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: latency === null ? 'var(--text-muted)' : latency < 300 ? 'var(--accent-emerald)' : 'var(--accent-amber)', marginTop: '2px' }}>
                {latency === null ? '--' : `${latency}ms`}
              </div>
            </div>
          </div>
        </div>

        {/* Endpoints Tab Selector */}
        <div style={{ marginBottom: '1rem' }}>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600, marginBottom: '0.5rem' }}>
            SERVICE ENDPOINTS ({service.endpoints.length})
          </div>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
            {service.endpoints.map((ep, idx) => (
              <button
                key={`${ep.method} ${ep.path}`}
                aria-pressed={selectedEndpointIndex === idx}
                onClick={() => setSelectedEndpointIndex(idx)}
                style={{
                  padding: '0.45rem 0.85rem',
                  maxWidth: '100%',
                  overflowWrap: 'anywhere',
                  borderRadius: 'var(--radius-md)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  border:
                    selectedEndpointIndex === idx
                      ? '1px solid var(--accent-cyan)'
                      : '1px solid var(--border-glass)',
                  background:
                    selectedEndpointIndex === idx ? 'rgba(0, 245, 255, 0.12)' : 'var(--bg-secondary)',
                  color: selectedEndpointIndex === idx ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                }}
              >
                <span
                  style={{
                    color: ep.method === 'GET' ? 'var(--accent-emerald)' : 'var(--accent-amber)',
                  }}
                >
                  {ep.method}
                </span>
                <span>{ep.path}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Selected Endpoint Deep Dive */}
        <div
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-glass)',
            borderRadius: 'var(--radius-md)',
            padding: '1.25rem',
            marginBottom: '1.5rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '0.75rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.85rem',
                  fontWeight: 700,
                  padding: '3px 8px',
                  borderRadius: '4px',
                  background: currentEp.method === 'GET' ? 'rgba(16, 185, 129, 0.2)' : 'rgba(245, 158, 11, 0.2)',
                  color: currentEp.method === 'GET' ? 'var(--accent-emerald)' : 'var(--accent-amber)',
                }}
              >
                {currentEp.method}
              </span>
              <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, fontSize: '1.05rem', overflowWrap: 'anywhere' }}>
                {currentEp.path}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem 1rem' }}>
              <div className="detail-price">
                <span style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--accent-cyan)' }}>
                  ${currentEp.price_usd}
                </span>
                <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)', display: 'block' }}>
                  {calculateTokenUnits(currentEp.price_usd)} units
                </span>
              </div>
              <button
                className="btn btn-primary"
                onClick={() => {
                  onClose();
                  onOpenPlayground(service, currentEp);
                }}
                style={{ padding: '0.45rem 1rem', fontSize: '0.82rem' }}
              >
                <Play size={13} />
                Test in Playground
              </button>
            </div>
          </div>

          <p style={{ fontSize: '0.88rem', color: 'var(--text-secondary)', marginBottom: '1rem' }}>
            {currentEp.summary}
          </p>

          {KITE_CHAINS[service.network] && (
            <CallEstimate key={service.name} price={currentEp.price_usd}
              decimals={KITE_CHAINS[service.network].assetDecimals} />
          )}

          {/* Pitfalls alert if present */}
          {currentEp.pitfalls && currentEp.pitfalls.length > 0 && (
            <div
              style={{
                background: 'rgba(245, 158, 11, 0.1)',
                border: '1px solid rgba(245, 158, 11, 0.25)',
                borderRadius: 'var(--radius-sm)',
                padding: '0.75rem',
                marginBottom: '1rem',
                display: 'flex',
                alignItems: 'flex-start',
                gap: '0.6rem',
              }}
            >
              <AlertTriangle size={16} color="var(--accent-amber)" style={{ marginTop: '2px', flexShrink: 0 }} />
              <div>
                <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-amber)', marginBottom: '2px' }}>
                  DEVELOPER PITFALLS & CALL CAVEATS
                </div>
                <ul style={{ margin: 0, paddingLeft: '1.2rem', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  {currentEp.pitfalls.map((pitfall, pIdx) => (
                    <li key={pIdx}>{pitfall}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          <ExampleRequestDetails example={currentEp.example_request} />

          {/* Interactive Code Generator Component */}
          <div style={{ marginTop: '1.25rem' }}>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
              DEVELOPER CODE SNIPPETS
            </div>
            <CodeSnippetGenerator service={service} endpoint={currentEp} />
          </div>
        </div>
      </div>
    </dialog>
  );
};
