import React, { useState, useEffect, useCallback, useLayoutEffect, useRef } from 'react';
import { Navbar, type NavTab } from './components/common/Navbar.js';
import { useDisplayedHealth } from './components/directory/useDisplayedHealth.js';
import { DEFAULT_DIRECTORY_QUERY } from './lib/directory-query.js';
import { DirectoryView } from './components/directory/DirectoryView.js';
import { DirectoryProvenanceDetails } from './components/directory/DirectoryProvenanceDetails.js';
import { ServiceDetailModal } from './components/directory/ServiceDetailModal.js';
import { PlaygroundView } from './components/playground/PlaygroundView.js';
import { ManifestBuilderView } from './components/builder/ManifestBuilderView.js';
import { TestnetE2ESuite } from './components/e2e/TestnetE2ESuite.js';
import { DocsView } from './components/docs/DocsView.js';
import { ProofLogDrawer } from './components/common/ProofLogDrawer.js';
import { DirectoryLoadError, loadDirectory, type DirectoryProvenance } from './services/directory-client.js';
import type { ServiceManifest, ServiceEndpoint } from './types/service.js';
import type { ServiceHealthStatus, HealthAutoRefreshInterval } from './types/health.js';
import { createHealthRefreshController, healthTargetKey } from './services/health-prober.js';
import { getStoredProofs, subscribeToProofs } from './services/proof-logger.js';
import { linkedServiceName, withLinkedService } from './lib/service-link.js';

export type DirectoryFeedbackState = {
  kind: 'loading' | 'ready' | 'empty' | 'stale' | 'failed';
  message: string;
};

export const DirectoryFeedback: React.FC<{state: DirectoryFeedbackState}> = ({state}) => {
  const heading = {
    loading: 'Loading service directory', ready: 'Directory loaded',
    empty: 'No directory entries', stale: 'Stale directory snapshot',
    failed: 'Directory unavailable',
  }[state.kind];
  return (
    <p role={state.kind === 'failed' ? 'alert' : 'status'}
      aria-live={state.kind === 'failed' ? 'assertive' : 'polite'} aria-atomic="true">
      <strong>{heading}.</strong>{state.message ? ` ${state.message}` : ''}
    </p>
  );
};

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<NavTab>('directory');
  const previousTab = useRef(activeTab);
  useLayoutEffect(() => {
    // 仅实际切换视图时回到开头；首次加载、同页筛选和抽屉状态保留当前阅读位置。
    if (previousTab.current === activeTab) return;
    previousTab.current = activeTab;
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  }, [activeTab]);
  // Keep the query across tab changes without persisting search text beyond this page.
  const [directoryQuery, setDirectoryQuery] = useState(DEFAULT_DIRECTORY_QUERY);
  const [services, setServices] = useState<ServiceManifest[]>([]);
  const [directoryState, setDirectoryState] = useState<DirectoryFeedbackState>({
    kind:'loading',message:'',
  });
  const [registry, setRegistry] = useState<DirectoryProvenance | null>(null);
  const directorySource = registry?.source ?? null;
  const localServices = useRef(new Map<string,ServiceManifest>());
  // 同名服务更换网络或地址时重置详情和探测按钮，仅更新描述时保留选择。
  const [selectedService, setSelectedService] = useState<ServiceManifest | null>(null);
  // A ?service=<name> link opens that service once the first directory snapshot arrives.
  const pendingLink = useRef(typeof window === 'undefined' ? null : linkedServiceName(window.location.search));
  const [missingLink, setMissingLink] = useState<string | null>(null);
  const [playgroundTarget, setPlaygroundTarget] = useState<{
    service: ServiceManifest;
    endpoint?: ServiceEndpoint;
  } | null>(null);

  // Health prober state
  const [probeResults, setProbeResults] = useState<Record<string, ServiceHealthStatus>>({});
  const healthMap = useDisplayedHealth(probeResults, directoryState.kind === 'stale');
  const [isProbing, setIsProbing] = useState<boolean>(false);
  const [autoRefreshInterval, setAutoRefreshInterval] = useState<HealthAutoRefreshInterval>(30);
  const healthRefresh = useRef<ReturnType<typeof createHealthRefreshController> | null>(null);

  useLayoutEffect(() => {
    const controller = createHealthRefreshController((health, probing) => {
      setProbeResults(health);
      setIsProbing(probing);
    });
    healthRefresh.current = controller;
    return () => {
      controller.dispose();
      if (healthRefresh.current === controller) healthRefresh.current = null;
    };
  }, []);

  // Proof logs drawer state
  const [proofCount, setProofCount] = useState<number>(() => getStoredProofs().length);
  const [isProofDrawerOpen, setIsProofDrawerOpen] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    let snapshotSource: DirectoryProvenance['source'] | null = null;
    let hasSnapshot = false;
    let lastSnapshotCount = 0;
    const refresh = async () => {
      try {
        const directory = await loadDirectory();
        if (active) {
          const merged = new Map(directory.services.map(service => [service.name,service]));
          for (const [name,service] of localServices.current) merged.set(name,service);
          if (snapshotSource !== directory.registry.source) {
            setSelectedService(null);
            setPlaygroundTarget(null);
          } else {
            setSelectedService(previous => previous ? merged.get(previous.name) ?? null : null);
            // An explicitly selected playground target must follow the latest directory terms too.
            setPlaygroundTarget(previous => {
              if (!previous) return null;
              const service = merged.get(previous.service.name);
              if (!service) return null;
              const original = previous.endpoint;
              const endpoint = original && service.endpoints.find(item =>
                item.method === original.method && item.path === original.path);
              return { service, endpoint };
            });
          }
          if (pendingLink.current !== null) {
            const linked = directory.services.find(service => service.name === pendingLink.current);
            if (linked) setSelectedService(linked);
            else setMissingLink(pendingLink.current);
            pendingLink.current = null;
          }
          snapshotSource = directory.registry.source;
          hasSnapshot = true;
          lastSnapshotCount = merged.size;
          setServices([...merged.values()]);
          setRegistry(directory.registry);
          setDirectoryState({
            kind:directory.registry.stale ? 'stale' : merged.size === 0 ? 'empty' : 'ready',
            message:directory.note,
          });
        }
      } catch (error) {
        if (active) {
          const failedRegistry = error instanceof DirectoryLoadError ? error.registry : null;
          const message = error instanceof Error ? error.message : String(error);
          if (failedRegistry && snapshotSource !== failedRegistry.source) {
            snapshotSource = failedRegistry.source;
            hasSnapshot = false;
            setServices([...localServices.current.values()]);
            setSelectedService(null);
            setPlaygroundTarget(null);
          }
          setRegistry(previous => previous && (!failedRegistry || previous.source === failedRegistry.source)
            ? {...previous, stale:true, error:failedRegistry?.error ?? message}
            : failedRegistry);
          setDirectoryState({
            kind:hasSnapshot ? 'stale' : 'failed',
            message:(hasSnapshot
              ? lastSnapshotCount > 0 ? 'Showing previously loaded entries. ' : 'The last directory was empty. '
              : '') + message,
          });
        }
      }
    };
    void refresh();
    const timer = setInterval(() => {void refresh();}, 60_000);
    return () => {active = false;clearInterval(timer);};
  }, []);

  const runBatchProbe = useCallback(async (trigger: 'directory' | 'refresh') => {
    try {
      if (directorySource === null && services.length === 0) return;
      await healthRefresh.current?.refreshAll(services, {
        source: directorySource,
        coalesce: true,
        onlyIfChanged: trigger === 'directory',
      });
    } catch (err) {
      console.error('Batch probing error:', err);
    }
  }, [services, directorySource]);

  // Re-check an individual service
  const handleProbeSingle = useCallback(async (service: ServiceManifest) => {
    try {
      await healthRefresh.current?.refreshOne(service);
    } catch (err) {
      console.error(`Error probing service ${service.name}:`, err);
    }
  }, []);

  // Keep the timer's cadence while giving it the latest committed directory.
  const latestProbe = useRef(runBatchProbe);
  useLayoutEffect(() => {
    latestProbe.current = runBatchProbe;
    void runBatchProbe('directory');
  }, [runBatchProbe]);

  useEffect(() => {
    const unsubscribeProofs = subscribeToProofs((updated) => setProofCount(updated.length));
    return unsubscribeProofs;
  }, []);

  const hasServices = services.length > 0;
  useEffect(() => {
    if (!hasServices || autoRefreshInterval === 0) return;
    const timerId = setInterval(() => {
      void latestProbe.current('refresh');
    }, autoRefreshInterval * 1000);
    return () => clearInterval(timerId);
  }, [autoRefreshInterval, hasServices]);

  // Builder drafts exist only in this browser, so a link to one would open nothing elsewhere.
  const isLocalDraft = (service: ServiceManifest) => localServices.current.get(service.name) === service;
  const linkedName = activeTab === 'directory' && selectedService && !isLocalDraft(selectedService) ? selectedService.name : null;
  const shareUrl = linkedName && typeof window !== 'undefined' ? withLinkedService(window.location.href, linkedName) : undefined;

  // The address bar names the open service, so it can be copied or bookmarked as it is.
  useEffect(() => {
    if (pendingLink.current !== null || typeof window === 'undefined') return;
    const next = withLinkedService(window.location.href, linkedName);
    if (next !== window.location.href) window.history.replaceState(window.history.state, '', next);
  }, [linkedName, missingLink]);

  const handleOpenPlayground = (service: ServiceManifest, endpoint?: ServiceEndpoint) => {
    setPlaygroundTarget({ service, endpoint });
    setActiveTab('playground');
  };

  const handleTestInPlayground = (manifest: ServiceManifest) => {
    localServices.current.set(manifest.name,manifest);
    setServices((prev) => {
      const exists = prev.some((s) => s.name === manifest.name);
      return exists ? prev.map((s) => (s.name === manifest.name ? manifest : s)) : [manifest, ...prev];
    });
    setPlaygroundTarget({ service: manifest, endpoint: manifest.endpoints[0] });
    setActiveTab('playground');
  };

  const handleAddToDirectory = (manifest: ServiceManifest) => {
    localServices.current.set(manifest.name,manifest);
    setServices((prev) => {
      const exists = prev.some((s) => s.name === manifest.name);
      return exists ? prev.map((s) => (s.name === manifest.name ? manifest : s)) : [manifest, ...prev];
    });
  };

  let directoryDisplayState = directoryState;
  if (services.length > 0 && directoryState.kind === 'empty') {
    directoryDisplayState = {kind:'ready', message:'Showing locally added entries. The source directory was empty.'};
  }
  if (services.length > 0 && directoryState.kind === 'failed') {
    directoryDisplayState = {...directoryState, message:'Showing locally added entries. ' + directoryState.message};
  }

  return (
    <div className="app-container">
      <Navbar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        selectedNetwork={directoryQuery.network}
        onSelectNetwork={network => setDirectoryQuery(previous => ({ ...previous, network }))}
        proofCount={proofCount}
        onOpenProofLogs={() => setIsProofDrawerOpen(true)}
      />

      <main className="main-content">
        {activeTab === 'directory' && <DirectoryFeedback state={directoryDisplayState} />}
        {activeTab === 'directory' && missingLink && (
          <p role="status">
            The link asked for <code>{missingLink}</code>, which is not in this directory.{' '}
            <button type="button" className="btn btn-secondary" onClick={() => setMissingLink(null)}>Dismiss</button>
          </p>
        )}
        {activeTab === 'directory' && registry && <DirectoryProvenanceDetails registry={registry} />}
        {activeTab === 'directory' && <div aria-busy={directoryDisplayState.kind === 'loading'}>
          {services.length > 0 && (
            <DirectoryView
              services={services}
              healthMap={healthMap}
              isProbing={isProbing}
              onRunBatchProbe={() => runBatchProbe('refresh')}
              autoRefreshInterval={autoRefreshInterval}
              onChangeAutoRefresh={setAutoRefreshInterval}
              query={directoryQuery}
              onQueryChange={setDirectoryQuery}
              onSelectService={(srv) => setSelectedService(srv)}
              onOpenPlayground={(srv) => handleOpenPlayground(srv)}
            />
          )}
        </div>}

        {activeTab === 'playground' && directorySource !== 'demo' && <p>The demo payment playground is unavailable for this directory source. Directory metadata does not verify a payment destination.</p>}
        {activeTab === 'playground' && directorySource === 'demo' && services.length === 0 && <p>No directory entries are available for the playground.</p>}
        {activeTab === 'playground' && directorySource === 'demo' && services.length > 0 && (
          <PlaygroundView
            services={services}
            selectedService={playgroundTarget?.service || services[0]}
            selectedEndpoint={playgroundTarget?.endpoint || null}
            onSelectService={(srv) => setPlaygroundTarget({ service: srv })}
            onOpenProofLogs={() => setIsProofDrawerOpen(true)}
            isBuilderDraft={(srv) => localServices.current.get(srv.name) === srv}
          />
        )}

        {activeTab === 'builder' && (
          <ManifestBuilderView
            onTestInPlayground={handleTestInPlayground}
            onAddToDirectory={handleAddToDirectory}
          />
        )}

        {activeTab === 'e2e' && <TestnetE2ESuite />}

        {activeTab === 'docs' && <DocsView />}
      </main>

      {/* 详情只接收该服务的自有观测，缺少记录时保持未探测状态。 */}
      <ServiceDetailModal
        service={selectedService}
        health={
          selectedService && Object.hasOwn(healthMap, selectedService.name)
            ? healthMap[selectedService.name]
            : null
        }
        onClose={() => setSelectedService(null)}
        onOpenPlayground={(srv, ep) => handleOpenPlayground(srv, ep)}
        onRecheckHealth={handleProbeSingle}
        shareUrl={shareUrl}
        key={selectedService ? healthTargetKey(selectedService, directorySource) : 'closed'}
      />

      {/* Persistent Proof Logs Slide-out Drawer */}
      <ProofLogDrawer
        isOpen={isProofDrawerOpen}
        onClose={() => setIsProofDrawerOpen(false)}
      />

      {/* Footer */}
      <footer
        style={{
          borderTop: '1px solid var(--border-glass)',
          padding: '2rem 1.5rem',
          textAlign: 'center',
          color: 'var(--text-muted)',
          fontSize: '0.85rem',
        }}
      >
        <div style={{ maxWidth: '1280px', margin: '0 auto', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>Kite x402 Explorer & Playground — Built for the Autonomous Agent Economy</div>
          <div style={{ display: 'flex', gap: '1.25rem' }}>
            <span>Network: Kite eip155:2366 / 2368</span>
            <span>Protocol: x402 v2</span>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default App;
