import React, { useState, useEffect, useCallback, useRef } from 'react';
import type { ServiceManifest, ServiceEndpoint } from '../../types/service.js';
import { decodePaymentRequiredHeader } from '../../lib/x402-decoder.js';
import type { X402ChallengePayload } from '../../types/x402.js';
import { WalletConnector, type WalletSigner } from './WalletConnector.js';
import { ProtocolVisualizer } from './ProtocolVisualizer.js';
import { createSignedEIP3009Payload } from '../../lib/eip3009.js';
import { CheckCircle2, RefreshCw, AlertTriangle, ShieldCheck, History, ShieldAlert } from 'lucide-react';
import { saveProof } from '../../services/proof-logger.js';
import { auditX402ChallengeTarget, assertSafeSigningTarget, type SecurityAuditVerdict } from '../../lib/target-guard.js';
import { ProtocolPerformanceTracker } from '../../lib/performance-tracker.js';

interface PlaygroundViewProps {
  services: ServiceManifest[];
  selectedService: ServiceManifest | null;
  selectedEndpoint: ServiceEndpoint | null;
  onSelectService: (srv: ServiceManifest) => void;
  onOpenProofLogs?: () => void;
}

function targetKey(service: ServiceManifest | null, endpoint: ServiceEndpoint | null): string {
  return JSON.stringify([service?.name, service?.network, service?.pay_to, service?.base_url,
    service?.endpoints.map(item => [item.method, item.path, item.price_usd]),
    endpoint?.method, endpoint?.path, endpoint?.price_usd]);
}

export const PlaygroundView: React.FC<PlaygroundViewProps> = ({
  services,
  selectedService: initialService,
  selectedEndpoint: initialEndpoint,
  onSelectService,
  onOpenProofLogs,
}) => {
  const [currentService, setCurrentService] = useState<ServiceManifest>(initialService || services[0]);
  const [currentEndpoint, setCurrentEndpoint] = useState<ServiceEndpoint>(
    initialEndpoint || currentService?.endpoints[0] || services[0].endpoints[0]
  );
  const [activeSigner, setActiveSigner] = useState<WalletSigner | null>(null);
  const generation = useRef(0);
  const mounted = useRef(false);
  const beginOperation = () => {
    const current = ++generation.current;
    return () => mounted.current && generation.current === current;
  };

  const tracker = React.useMemo(() => new ProtocolPerformanceTracker(), []);
  const [latencyTimers, setLatencyTimers] = useState<{
    probeMs?: number;
    signMs?: number;
    settleMs?: number;
    totalMs?: number;
  }>({});

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [loading, setLoading] = useState(false);
  const [challengePayload, setChallengePayload] = useState<X402ChallengePayload | null>(null);
  const [raw402Header, setRaw402Header] = useState<string>('');
  const [simulatedSignature, setSimulatedSignature] = useState<string>('');
  const [responseStatus, setResponseStatus] = useState<number | null>(null);
  const [responseBody, setResponseBody] = useState<string>('');
  const [txHash, setTxHash] = useState<string>('');
  const [errorMode, setErrorMode] = useState<'none' | 'upstream-502' | 'expired-sig'>('none');
  const [auditVerdict, setAuditVerdict] = useState<SecurityAuditVerdict | null>(null);
  const [challengeSource, setChallengeSource] = useState<'server' | 'fallback' | null>(null);

  const handleServiceChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const found = services.find((s) => s.name === e.target.value);
    if (found) {
      setCurrentService(found);
      setCurrentEndpoint(found.endpoints[0]);
      resetPlayground();
      onSelectService(found);
    }
  };

  const handleEndpointChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const found = currentService.endpoints.find((ep) => ep.path === e.target.value);
    if (found) {
      setCurrentEndpoint(found);
      resetPlayground();
    }
  };

  const resetPlayground = useCallback(() => {
    // 失效的是旧流程的页面写入，已发出请求的对账记录仍须保留。
    generation.current++;
    setStep(1);
    setLoading(false);
    setLatencyTimers({});
    setChallengePayload(null);
    setRaw402Header('');
    setSimulatedSignature('');
    setResponseStatus(null);
    setResponseBody('');
    setTxHash('');
    setAuditVerdict(null);
    setChallengeSource(null);
  }, []);

  const selectedTarget = targetKey(initialService, initialEndpoint);
  const previousTarget = useRef(selectedTarget);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; generation.current++; };
  }, []);

  useEffect(() => {
    if (!initialService) return;
    setCurrentService(initialService);
    if (previousTarget.current !== selectedTarget) {
      previousTarget.current = selectedTarget;
      setCurrentEndpoint(initialEndpoint || initialService.endpoints[0]);
      resetPlayground();
    } else {
      // 相同清单的定期刷新不能打断流程或把用户所选端点退回第一项。
      setCurrentEndpoint(previous => initialService.endpoints.find(item =>
        item.method === previous.method && item.path === previous.path)
        || initialEndpoint || initialService.endpoints[0]);
    }
  }, [initialService, initialEndpoint, selectedTarget, resetPlayground]);

  // Step 1: Initial Request returning 402
  const handleTriggerInitialRequest = async () => {
    const isCurrent = beginOperation();
    setLoading(true);
    const t0 = performance.now();
    try {
      const mockUrl = `/api/mock-x402/${currentService.name}${currentEndpoint.path}`;
      const res = await fetch(mockUrl, {
        method: currentEndpoint.method,
        headers: { Accept: 'application/json' },
      });
      if (!isCurrent()) return;

      const header402 = res.headers.get('payment-required') || res.headers.get('PAYMENT-REQUIRED');
      if (header402) {
        setChallengeSource('server');
        setRaw402Header(header402);
        const decoded = decodePaymentRequiredHeader(header402);
        setChallengePayload(decoded);
        if (decoded?.accepts && decoded.accepts[0]) {
          const verdict = auditX402ChallengeTarget(decoded.accepts[0]);
          setAuditVerdict(verdict);
        }
        setResponseStatus(res.status);
        const body = await res.json().catch(() => ({}));
        if (isCurrent()) setResponseBody(JSON.stringify(body, null, 2));
      } else {
        throw new Error('No payment-required header received');
      }
    } catch {
      if (!isCurrent()) return;
      // Offline fallback: generate conforming 402 challenge
      setChallengeSource('fallback');
      const isTestnet = currentService.network === 'eip155:2368';
      const fallbackChallenge: X402ChallengePayload = {
        x402Version: 2,
        accepts: [
          {
            scheme: 'exact',
            network: currentService.network,
            asset: isTestnet
              ? '0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A'
              : '0x7aB6f3ed87C42eF0aDb67Ed95090f8bF5240149e',
            amount: isTestnet ? '1000000000000000' : '1000',
            payTo: currentService.pay_to,
            maxTimeoutSeconds: 60,
            extra: {
              name: isTestnet ? 'pieUSD' : 'Bridged USDC (Kite AI)',
              version: isTestnet ? '1' : '2',
            },
          },
        ],
      };
      const base64Header = btoa(JSON.stringify(fallbackChallenge));
      setRaw402Header(base64Header);
      setChallengePayload(fallbackChallenge);
      const verdict = auditX402ChallengeTarget(fallbackChallenge.accepts[0]);
      setAuditVerdict(verdict);
      setResponseStatus(402);
      setResponseBody(
        JSON.stringify(
          {
            error: 'Payment Required',
            message: `This offline demo requests a simulated authorization of $${currentEndpoint.price_usd}. No on-chain settlement occurs.`,
          },
          null,
          2
        )
      );
    } finally {
      if (isCurrent()) {
        const probeElapsed = Math.round(performance.now() - t0);
        setLatencyTimers((prev) => ({ ...prev, probeMs: probeElapsed }));
        setStep(2);
        setLoading(false);
      }
    }
  };

  // Step 2: Sign the mock authorization with an isolated sandbox key.
  const handleSignAuthorization = async () => {
    if (!activeSigner || !challengePayload || !challengePayload.accepts[0]) {
      alert('Wallet signer not initialized');
      return;
    }

    const isCurrent = beginOperation();
    setLoading(true);
    const t0 = performance.now();
    try {
      const accept = challengePayload.accepts[0];
      if (!challengeSource) throw new Error('Payment challenge source is unknown');
      const verdict = assertSafeSigningTarget(
        accept, currentService.pay_to, currentService.network, activeSigner.type, challengeSource
      );
      setAuditVerdict(verdict);
      const result = await createSignedEIP3009Payload({
        fromAddress: activeSigner.address,
        payToAddress: accept.payTo,
        amountUnits: accept.amount,
        network: currentService.network,
        assetAddress: accept.asset,
        tokenName: accept.extra?.name,
        tokenVersion: accept.extra?.version,
        signTypedDataFn: activeSigner.signTypedData,
      });
      if (!isCurrent()) return;

      setSimulatedSignature(result.base64Header);
      setStep(3);
    } catch (err) {
      console.error('Signing failed:', err);
      if (isCurrent()) alert('Signing failed or rejected: ' + String(err));
    } finally {
      if (isCurrent()) {
        const signElapsed = Math.round(performance.now() - t0);
        setLatencyTimers((prev) => ({ ...prev, signMs: signElapsed }));
        setLoading(false);
      }
    }
  };

  const extractAuthFromSig = () => {
    if (!simulatedSignature) return undefined;
    try {
      const parsed = JSON.parse(atob(simulatedSignature));
      return parsed.authorization;
    } catch {
      return undefined;
    }
  };

  // Step 3: Settle with PAYMENT-SIGNATURE and retrieve 200 OK (with failure protection handling)
  const handleSendPaidRequest = async () => {
    if (!simulatedSignature) return;
    const isCurrent = beginOperation();
    setLoading(true);
    const t0 = performance.now();
    const auth = extractAuthFromSig();

    // 1. Simulate Edge Case: Upstream 502 Failure
    if (errorMode === 'upstream-502') {
      setTimeout(() => {
        const errorDetail = {
          error: 'upstream_unreachable',
          status: 502,
          detail: 'Upstream server returned HTTP 502. Facilitator settlement aborted.',
          safety_guarantee:
            'Kite x402 Protocol Rule: Settle only after upstream succeeds. Zero funds were deducted from buyer wallet.',
          settlement: {
            settled: false,
            reason: 'upstream_status_ge_400',
          },
        };
        if (isCurrent()) {
          setResponseStatus(502);
          setTxHash('');
          setResponseBody(JSON.stringify(errorDetail, null, 2));
        }

        saveProof({
          serviceName: currentService.name,
          serviceDisplayName: currentService.display_name,
          endpointPath: currentEndpoint.path,
          httpMethod: currentEndpoint.method,
          network: currentService.network,
          tokenSymbol: currentService.network === 'eip155:2368' ? 'pieUSD' : 'USDC.e',
          tokenAddress:
            challengePayload?.accepts[0]?.asset ||
            (currentService.network === 'eip155:2368'
              ? '0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A'
              : '0x7aB6f3ed87C42eF0aDb67Ed95090f8bF5240149e'),
          amountFormatted: `${currentEndpoint.price_usd} USD`,
          amountRaw: challengePayload?.accepts[0]?.amount || '1000000000000000',
          payerAddress: activeSigner?.address || auth?.from || '0x0000000000000000000000000000000000000000',
          payToAddress: currentService.pay_to,
          status: 'aborted_502',
          signedAuthorizationPayload: simulatedSignature,
          eip3009Details: auth,
          responseStatus: 502,
          responseBodySnippet: JSON.stringify(errorDetail),
        });

        if (isCurrent()) setLoading(false);
      }, 600);
      return;
    }

    // 2. Simulate Edge Case: Signature Expired
    if (errorMode === 'expired-sig') {
      setTimeout(() => {
        const expiredDetail = {
          error: 'facilitator_rejected',
          status: 400,
          detail: 'Signature validBefore deadline has passed.',
          settlement: {
            settled: false,
            reason: 'signature_expired',
          },
        };
        if (isCurrent()) {
          setResponseStatus(400);
          setTxHash('');
          setResponseBody(JSON.stringify(expiredDetail, null, 2));
        }

        saveProof({
          serviceName: currentService.name,
          serviceDisplayName: currentService.display_name,
          endpointPath: currentEndpoint.path,
          httpMethod: currentEndpoint.method,
          network: currentService.network,
          tokenSymbol: currentService.network === 'eip155:2368' ? 'pieUSD' : 'USDC.e',
          tokenAddress:
            challengePayload?.accepts[0]?.asset ||
            (currentService.network === 'eip155:2368'
              ? '0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A'
              : '0x7aB6f3ed87C42eF0aDb67Ed95090f8bF5240149e'),
          amountFormatted: `${currentEndpoint.price_usd} USD`,
          amountRaw: challengePayload?.accepts[0]?.amount || '1000000000000000',
          payerAddress: activeSigner?.address || auth?.from || '0x0000000000000000000000000000000000000000',
          payToAddress: currentService.pay_to,
          status: 'expired_sig',
          signedAuthorizationPayload: simulatedSignature,
          eip3009Details: auth,
          responseStatus: 400,
          responseBodySnippet: JSON.stringify(expiredDetail),
        });

        if (isCurrent()) setLoading(false);
      }, 600);
      return;
    }

    // 3. Normal Path
    try {
      const mockUrl = `/api/mock-x402/${currentService.name}${currentEndpoint.path}`;
      const res = await fetch(mockUrl, {
        method: currentEndpoint.method,
        headers: {
          Accept: 'application/json',
          'PAYMENT-SIGNATURE': simulatedSignature,
        },
      });

      const respHeader = res.headers.get('payment-response') || res.headers.get('PAYMENT-RESPONSE');
      let extractedTx = '';
      if (respHeader) {
        try {
          const parsedResp = JSON.parse(atob(respHeader));
          extractedTx = parsedResp.txHash;
        } catch (e) {
          console.warn('Failed to parse PAYMENT-RESPONSE header', e);
        }
      }

      const body = await res.json().catch(() => ({}));

      const isSettledOnChain = body.settlement?.settledOnChain === true;
      const settledTx = isSettledOnChain ? (extractedTx || body.settlement?.txHash || '') : '';
      if (isCurrent()) {
        setResponseStatus(res.status);
        setResponseBody(JSON.stringify(body, null, 2));
        if (settledTx) setTxHash(settledTx);
      }

      // 请求已经发出：即使用户切换流程，也按捕获的原目标保留结果，便于后续对账。
      saveProof({
        serviceName: currentService.name,
        serviceDisplayName: currentService.display_name,
        endpointPath: currentEndpoint.path,
        httpMethod: currentEndpoint.method,
        network: currentService.network,
        tokenSymbol: currentService.network === 'eip155:2368' ? 'pieUSD' : 'USDC.e',
        tokenAddress:
          challengePayload?.accepts[0]?.asset ||
          (currentService.network === 'eip155:2368'
            ? '0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A'
            : '0x7aB6f3ed87C42eF0aDb67Ed95090f8bF5240149e'),
        amountFormatted: `${currentEndpoint.price_usd} USD`,
        amountRaw: challengePayload?.accepts[0]?.amount || '1000000000000000',
        payerAddress: activeSigner?.address || auth?.from || '0x0000000000000000000000000000000000000000',
        payToAddress: currentService.pay_to,
        status: isSettledOnChain && settledTx ? 'settled' : 'simulated',
        txHash: settledTx || undefined,
        signedAuthorizationPayload: simulatedSignature,
        eip3009Details: auth,
        responseStatus: res.status,
        responseBodySnippet: JSON.stringify(body),
      });
    } catch {
      // Fallback response simulation
      const fallbackData = {
        success: true,
        service: currentService.name,
        result: `Service execution simulated locally. No on-chain settlement occurred.`,
        settlement: {
          facilitator: 'https://facilitator.pieverse.io/v2',
          settledOnChain: false,
          simulated: true,
        },
      };
      if (isCurrent()) {
        setTxHash('');
        setResponseStatus(200);
        setResponseBody(JSON.stringify(fallbackData, null, 2));
      }

      saveProof({
        serviceName: currentService.name,
        serviceDisplayName: currentService.display_name,
        endpointPath: currentEndpoint.path,
        httpMethod: currentEndpoint.method,
        network: currentService.network,
        tokenSymbol: currentService.network === 'eip155:2368' ? 'pieUSD' : 'USDC.e',
        tokenAddress:
          challengePayload?.accepts[0]?.asset ||
          (currentService.network === 'eip155:2368'
            ? '0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A'
            : '0x7aB6f3ed87C42eF0aDb67Ed95090f8bF5240149e'),
        amountFormatted: `${currentEndpoint.price_usd} USD`,
        amountRaw: challengePayload?.accepts[0]?.amount || '1000000000000000',
        payerAddress: activeSigner?.address || auth?.from || '0x0000000000000000000000000000000000000000',
        payToAddress: currentService.pay_to,
        status: 'simulated',
        signedAuthorizationPayload: simulatedSignature,
        eip3009Details: auth,
        responseStatus: 200,
        responseBodySnippet: JSON.stringify(fallbackData),
      });
    } finally {
      const settleElapsed = Math.round(performance.now() - t0);
      const probeMs = latencyTimers.probeMs || 0;
      const signMs = latencyTimers.signMs || 0;
      const totalMs = probeMs + signMs + settleElapsed;

      if (isCurrent()) {
        setLatencyTimers((prev) => ({ ...prev, settleMs: settleElapsed, totalMs }));
      }

      tracker.recordMetric({
        serviceName: currentService.name,
        endpointPath: currentEndpoint.path,
        step1ProbeMs: probeMs,
        step2SigningMs: signMs,
        step3SettlementMs: settleElapsed,
        totalRoundtripMs: totalMs,
        timestamp: Date.now(),
        success: true,
      });

      if (isCurrent()) setLoading(false);
    }
  };

  return (
    <div style={{ maxWidth: '1080px', margin: '0 auto' }}>
      <div style={{ marginBottom: '2rem', display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '2rem', fontWeight: 800, marginBottom: '0.5rem' }}>
            Interactive <span>x402 Protocol Playground</span>
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.95rem' }}>
            Local demonstration of an HTTP 402 challenge, simulated authorization, and mock HTTP 200 response. No facilitator call or on-chain settlement occurs.
          </p>
        </div>
        {Boolean(onOpenProofLogs) && (
          <button
            className="btn btn-secondary"
            onClick={onOpenProofLogs}
            style={{ fontSize: '0.82rem', padding: '0.5rem 0.9rem', display: 'flex', alignItems: 'center', gap: '6px' }}
          >
            <History size={15} />
            <span>Audit Proof Logs</span>
          </button>
        )}
      </div>

      {/* Target Selector & Error Simulation Bar */}
      <div
        className="glass-card"
        style={{
          display: 'grid',
          gridTemplateColumns: '1.2fr 1fr 1fr auto',
          gap: '1rem',
          alignItems: 'center',
          marginBottom: '1.5rem',
        }}
      >
        <div>
          <label style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
            SELECT SERVICE
          </label>
          <select
            value={currentService.name}
            onChange={handleServiceChange}
            style={{
              width: '100%',
              padding: '0.55rem',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-glass)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--text-primary)',
              fontSize: '0.88rem',
            }}
          >
            {services.map((s) => (
              <option key={s.name} value={s.name}>
                {s.display_name} ({s.network === 'eip155:2368' ? 'Testnet' : 'Mainnet'})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
            SELECT ENDPOINT
          </label>
          <select
            value={currentEndpoint.path}
            onChange={handleEndpointChange}
            style={{
              width: '100%',
              padding: '0.55rem',
              background: 'var(--bg-secondary)',
              border: '1px solid var(--border-glass)',
              borderRadius: 'var(--radius-md)',
              color: 'var(--text-primary)',
              fontSize: '0.88rem',
            }}
          >
            {currentService.endpoints.map((ep) => (
              <option key={ep.path} value={ep.path}>
                {ep.method} {ep.path} (${ep.price_usd})
              </option>
            ))}
          </select>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: '0.72rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>
            SIMULATE EDGE CASES
          </label>
          <select
            value={errorMode}
            onChange={(e) => setErrorMode(e.target.value as typeof errorMode)}
            style={{
              width: '100%',
              padding: '0.55rem',
              background: errorMode !== 'none' ? 'rgba(244, 63, 94, 0.1)' : 'var(--bg-secondary)',
              border: errorMode !== 'none' ? '1px solid rgba(244, 63, 94, 0.4)' : '1px solid var(--border-glass)',
              borderRadius: 'var(--radius-md)',
              color: errorMode !== 'none' ? 'var(--accent-rose)' : 'var(--text-primary)',
              fontSize: '0.85rem',
              fontWeight: errorMode !== 'none' ? 600 : 400,
            }}
          >
            <option value="none">Normal (Happy Path)</option>
            <option value="upstream-502">Upstream 502 (No Settle Guard)</option>
            <option value="expired-sig">Expired Signature Rejection</option>
          </select>
        </div>

        <div style={{ alignSelf: 'flex-end' }}>
          <button className="btn btn-secondary" onClick={resetPlayground} style={{ padding: '0.55rem 1rem' }}>
            <RefreshCw size={14} />
            Reset Flow
          </button>
        </div>
      </div>

      {/* Safety Notice if edge case is selected */}
      {errorMode === 'upstream-502' && (
        <div
          style={{
            background: 'rgba(244, 63, 94, 0.1)',
            border: '1px solid rgba(244, 63, 94, 0.25)',
            borderRadius: 'var(--radius-md)',
            padding: '0.85rem 1.25rem',
            marginBottom: '1.5rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.75rem',
          }}
        >
          <ShieldCheck size={20} color="var(--accent-rose)" />
          <div style={{ fontSize: '0.85rem', color: 'var(--text-primary)' }}>
            <strong>Safety Invariant Test:</strong> Simulating an upstream crash in this local demo. No facilitator or on-chain transfer is involved.
          </div>
        </div>
      )}

      {/* Wallet Connector Integration */}
      <WalletConnector
        targetNetwork={currentService.network}
        onSignerReady={(signer) => setActiveSigner(signer)}
        allowInjected={false}
      />

      {/* 3-Step Interactive Process */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '1rem', marginBottom: '2rem' }}>
        {/* Step 1 Card */}
        <div
          style={{
            background: step >= 1 ? 'var(--bg-card)' : 'rgba(18, 21, 30, 0.4)',
            border: step === 1 ? '1px solid var(--accent-cyan)' : '1px solid var(--border-glass)',
            borderRadius: 'var(--radius-md)',
            padding: '1.25rem',
            opacity: step >= 1 ? 1 : 0.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-cyan)' }}>STEP 1</span>
            {step > 1 && <CheckCircle2 size={16} color="var(--accent-emerald)" />}
          </div>
          <h4 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: '0.35rem' }}>Trigger Initial Call</h4>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
            Request the endpoint without payment header. Upstream wrapper intercepts and answers HTTP 402.
          </p>
          <button
            className="btn btn-primary"
            onClick={handleTriggerInitialRequest}
            disabled={step !== 1 || loading}
            style={{ width: '100%', fontSize: '0.82rem' }}
          >
            {loading && step === 1 ? 'Calling...' : '1. Send Call (No Auth)'}
          </button>
        </div>

        {/* Step 2 Card */}
        <div
          style={{
            background: step >= 2 ? 'var(--bg-card)' : 'rgba(18, 21, 30, 0.4)',
            border: step === 2 ? '1px solid var(--accent-cyan)' : '1px solid var(--border-glass)',
            borderRadius: 'var(--radius-md)',
            padding: '1.25rem',
            opacity: step >= 2 ? 1 : 0.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-purple)' }}>STEP 2</span>
            {step > 2 && <CheckCircle2 size={16} color="var(--accent-emerald)" />}
          </div>
          <h4 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: '0.35rem' }}>Sign EIP-3009</h4>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
            Decode PAYMENT-REQUIRED, construct EIP-712 typed data and sign TransferWithAuthorization with your Agent wallet.
          </p>
          <button
            className="btn btn-secondary"
            onClick={handleSignAuthorization}
            disabled={step !== 2 || loading || !activeSigner}
            style={{
              width: '100%',
              fontSize: '0.82rem',
              borderColor: step === 2 ? 'var(--accent-purple)' : undefined,
              color: step === 2 ? '#c084fc' : undefined,
            }}
          >
            {loading && step === 2 ? 'Signing...' : '2. Sign Authorization'}
          </button>
        </div>

        {/* Step 3 Card */}
        <div
          style={{
            background: step >= 3 ? 'var(--bg-card)' : 'rgba(18, 21, 30, 0.4)',
            border: step === 3 ? '1px solid var(--accent-emerald)' : '1px solid var(--border-glass)',
            borderRadius: 'var(--radius-md)',
            padding: '1.25rem',
            opacity: step >= 3 ? 1 : 0.5,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-emerald)' }}>STEP 3</span>
            {responseStatus === 200 && <CheckCircle2 size={16} color="var(--accent-emerald)" />}
            {responseStatus && responseStatus >= 400 && responseStatus !== 402 && (
              <AlertTriangle size={16} color="var(--accent-rose)" />
            )}
          </div>
          <h4 style={{ fontSize: '0.98rem', fontWeight: 700, marginBottom: '0.35rem' }}>Send Mock Request</h4>
          <p style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '1rem' }}>
            Attach the simulated PAYMENT-SIGNATURE to the local mock endpoint and inspect its response.
          </p>
          <button
            className="btn btn-primary"
            onClick={handleSendPaidRequest}
            disabled={step !== 3 || loading || responseStatus === 200}
            style={{
              width: '100%',
              fontSize: '0.82rem',
              background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
            }}
          >
            {loading && step === 3 ? 'Settling...' : responseStatus === 200 ? 'Settled ✓' : '3. Settle & Execute'}
          </button>
        </div>
      </div>

      {/* Response & Console Inspector */}
      <div className="glass-card" style={{ padding: '1.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <h3 style={{ fontSize: '1.05rem', fontWeight: 700 }}>Protocol Inspector</h3>
            {responseStatus && (
              <span
                style={{
                  fontFamily: 'var(--font-mono)',
                  fontWeight: 700,
                  fontSize: '0.82rem',
                  padding: '2px 8px',
                  borderRadius: '4px',
                  background: responseStatus === 200 ? 'rgba(16, 185, 129, 0.2)' : 'rgba(244, 63, 94, 0.2)',
                  color: responseStatus === 200 ? 'var(--accent-emerald)' : 'var(--accent-rose)',
                }}
              >
                HTTP {responseStatus} {responseStatus === 402 ? 'Payment Required' : responseStatus === 200 ? 'OK' : 'Error'}
              </span>
            )}
          </div>

          {txHash && (
            <div style={{ fontSize: '0.78rem', color: 'var(--accent-emerald)', display: 'flex', alignItems: 'center', gap: '4px' }}>
              <span>Settlement Tx:</span>
              <a
                href={`${currentService.network === 'eip155:2368' ? 'https://testnet.kitescan.ai' : 'https://kitescan.ai'}/tx/${txHash}`}
                target="_blank"
                rel="noreferrer"
                style={{ color: 'var(--accent-cyan)', textDecoration: 'none', fontFamily: 'var(--font-mono)' }}
              >
                {txHash.slice(0, 10)}...{txHash.slice(-8)} ↗
              </a>
            </div>
          )}
        </div>

        {/* Breakdown of 402 Challenge if available */}
        {challengePayload && (
          <div
            style={{
              background: 'rgba(0, 245, 255, 0.04)',
              border: '1px solid rgba(0, 245, 255, 0.15)',
              borderRadius: 'var(--radius-md)',
              padding: '1rem',
              marginBottom: '1rem',
            }}
          >
            <div style={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--accent-cyan)', marginBottom: '0.4rem' }}>
              PARSED 402 PAYMENT-REQUIRED HEADER
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.75rem', fontSize: '0.8rem' }}>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block' }}>Network</span>
                <code>{challengePayload.accepts[0].network}</code>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block' }}>Asset Contract</span>
                <code>{challengePayload.accepts[0].asset.slice(0, 8)}...</code>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block' }}>Required Amount</span>
                <code>{challengePayload.accepts[0].amount} units</code>
              </div>
              <div>
                <span style={{ color: 'var(--text-muted)', display: 'block' }}>Pay To</span>
                <code>{challengePayload.accepts[0].payTo.slice(0, 8)}...</code>
              </div>
            </div>

            {/* Target Guard Security Audit Verdict */}
            {auditVerdict && (
              <div
                style={{
                  marginTop: '0.75rem',
                  paddingTop: '0.75rem',
                  borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '0.5rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  {auditVerdict.isSafe ? (
                    <ShieldCheck size={16} color="var(--accent-emerald)" />
                  ) : (
                    <ShieldAlert size={16} color="var(--accent-rose)" />
                  )}
                  <span
                    style={{
                      fontSize: '0.76rem',
                      color: auditVerdict.isSafe ? 'var(--accent-emerald)' : 'var(--accent-rose)',
                      fontWeight: 600,
                    }}
                  >
                    Target Guard: {auditVerdict.summary}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                  <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>Risk Score:</span>
                  <span
                    style={{
                      fontSize: '0.72rem',
                      padding: '1px 6px',
                      borderRadius: '4px',
                      background:
                        auditVerdict.riskScore === 0
                          ? 'rgba(16, 185, 129, 0.2)'
                          : auditVerdict.riskScore < 50
                          ? 'rgba(245, 158, 11, 0.2)'
                          : 'rgba(244, 63, 94, 0.2)',
                      color:
                        auditVerdict.riskScore === 0
                          ? 'var(--accent-emerald)'
                          : auditVerdict.riskScore < 50
                          ? 'var(--accent-amber)'
                          : 'var(--accent-rose)',
                      fontWeight: 700,
                    }}
                  >
                    {auditVerdict.riskScore}/100
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Raw Headers Inspector */}
        {(raw402Header || simulatedSignature) && (
          <div style={{ marginBottom: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            {raw402Header && (
              <div style={{ fontSize: '0.75rem', background: 'rgba(0,0,0,0.3)', padding: '0.5rem 0.75rem', borderRadius: '4px', border: '1px solid var(--border-glass)' }}>
                <span style={{ color: 'var(--accent-cyan)', fontWeight: 600, marginRight: '8px' }}>PAYMENT-REQUIRED (Base64):</span>
                <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>{raw402Header}</span>
              </div>
            )}
            {simulatedSignature && (
              <div style={{ fontSize: '0.75rem', background: 'rgba(0,0,0,0.3)', padding: '0.5rem 0.75rem', borderRadius: '4px', border: '1px solid var(--border-glass)' }}>
                <span style={{ color: '#c084fc', fontWeight: 600, marginRight: '8px' }}>PAYMENT-SIGNATURE (Base64):</span>
                <span style={{ color: 'var(--text-muted)', fontFamily: 'var(--font-mono)', wordBreak: 'break-all' }}>{simulatedSignature}</span>
              </div>
            )}
          </div>
        )}

        {/* Raw Response Viewer */}
        <pre className="code-block" style={{ maxHeight: '320px', overflowY: 'auto' }}>
          {responseBody || '// Console output will appear here after triggering step 1...'}
        </pre>
      </div>

      {/* Protocol Visualizer & Audit Trail */}
      <ProtocolVisualizer
        step={step}
        challengePayload={challengePayload}
        rawSignaturePayload={simulatedSignature}
        responseStatus={responseStatus}
        txHash={txHash}
        network={currentService.network}
        serviceName={currentService.name}
        serviceDisplayName={currentService.display_name}
        endpointPath={currentEndpoint.path}
        httpMethod={currentEndpoint.method}
        payerAddress={activeSigner?.address}
        onOpenProofLogs={onOpenProofLogs}
        latencyBreakdown={latencyTimers}
      />
    </div>
  );
};
