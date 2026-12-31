import React, { useEffect, useRef, useState } from 'react';
import type { ServiceManifest, ServiceEndpoint } from '../../types/service.js';
import { generateCurlSnippet } from '../../lib/curl-snippet.js';
import { buildStreamChannelSnippet } from '../../lib/stream-channel-snippet.js';
import { Copy, Check, Terminal, FileCode, Bot } from 'lucide-react';
import { buildTsSnippet, buildPythonSnippet, buildGoSnippet, buildRustSnippet } from '../../lib/client-snippets.js';
import { buildAgentToolSnippet } from '../../lib/agent-tool-snippet.js';

interface CodeSnippetGeneratorProps {
  service: ServiceManifest;
  endpoint: ServiceEndpoint;
}

export type LangTab = 'curl' | 'ts' | 'python' | 'go' | 'rust' | 'agent' | 'swarm' | 'channel';

/** Visible warning shown only while a prototype-only snippet tab is selected. */
export const PrototypeSnippetNotice: React.FC<{ tab: LangTab }> = ({ tab }) => {
  const message = tab === 'swarm'
    ? 'Local prototype example only: this Swarm task shape is illustrative, not a published Kite SDK or service schema.'
    : tab === 'channel'
      ? 'Local prototype example only: ./stream-channel-router is Explorer-local source, not an installable package or published Kite SDK.'
      : '';

  // Keep the live region mounted while the tab changes so assistive technology
  // observes the updated warning instead of only a newly inserted node.
  return (
    <div aria-live="polite" aria-atomic="true">
      {message && (
        <p role="note" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          {message}
        </p>
      )}
    </div>
  );
};

export function buildSwarmSnippet(service: ServiceManifest, endpoint: ServiceEndpoint): string {
  return `// Local prototype only: this Swarm task shape is illustrative, not a published Kite SDK or service schema.
// Kite Agent Swarm Orchestrator DAG Node Definition
export interface SwarmAgentTask {
  taskId: string;
  targetEndpoint: string;
  serviceCostUsd: string;
  upstreamNetwork: string;
  dependencies: string[];
}

export const swarm${service.name.replace(/[^a-zA-Z0-9]/g, '')}Step: SwarmAgentTask = {
  taskId: "task_${service.name.replace(/-/g, '_')}_exec",
  targetEndpoint: ${JSON.stringify(endpoint.path)},
  serviceCostUsd: "${endpoint.price_usd}",
  upstreamNetwork: "${service.network}",
  dependencies: ["step_research_synthesis"],
};

// Swarm Bounty Split Matrix (100% total)
export const swarmBountyMatrix = [
  { role: "coordinator", bps: 4000 }, // 40%
  { role: "executor", bps: 4000 },    // 40%
  { role: "sentinel_verifier", bps: 2000 } // 20%
];`;
}

export const CodeSnippetGenerator: React.FC<CodeSnippetGeneratorProps> = ({
  service,
  endpoint,
}) => {
  // 仅向辅助技术声明当前示例语言；不改变代码生成、布局或复制状态。
  const [activeTab, setActiveTab] = useState<LangTab>('curl');
  const [copyResult, setCopyResult] = useState<{ text: string; status: 'pending' | 'copied' | 'failed' }>();
  const copyButtonRef = useRef<HTMLButtonElement>(null);
  const copyHadFocusRef = useRef(false);

  useEffect(() => {
    if (copyResult?.status !== 'copied') return;
    const timeout = setTimeout(() => setCopyResult(undefined), 2000);
    return () => clearTimeout(timeout);
  }, [copyResult]);

  const isTestnet = service.network === 'eip155:2368';
  const chainId = isTestnet ? 2368 : 2366;

  const handleCopy = async (text: string) => {
    if (copyResult?.status === 'pending') return;
    // Native disabled drops focus while pending; remember to restore it.
    copyHadFocusRef.current = document.activeElement === copyButtonRef.current;
    setCopyResult({ text, status: 'pending' });
    try {
      await navigator.clipboard.writeText(text);
      setCopyResult({ text, status: 'copied' });
    } catch {
      setCopyResult({ text, status: 'failed' });
    }
  };

  const getTsCode = () => {
    return buildTsSnippet(service, endpoint);
  };

  const getPythonCode = () => {
    return buildPythonSnippet(service, endpoint);
  };

  const getGoCode = () => {
    return buildGoSnippet(service, endpoint);
  };

  const getRustCode = () => {
    return buildRustSnippet(service, endpoint);
  };

  const getAgentToolCode = () => {
    return buildAgentToolSnippet(service, endpoint);
  };

  const getStreamChannelCode = () => {
    return buildStreamChannelSnippet(service, chainId);
  };

  const getActiveCode = () => {
    switch (activeTab) {
      case 'curl':
        return generateCurlSnippet(service, endpoint);
      case 'ts':
        return getTsCode();
      case 'python':
        return getPythonCode();
      case 'go':
        return getGoCode();
      case 'rust':
        return getRustCode();
      case 'agent':
        return getAgentToolCode();
      case 'swarm':
        return buildSwarmSnippet(service, endpoint);
      case 'channel':
        return getStreamChannelCode();
    }
  };

  const activeCode = getActiveCode();
  const copyStatus = copyResult?.status === 'pending' || copyResult?.text === activeCode
    ? copyResult.status
    : 'idle';

  useEffect(() => {
    if (copyStatus !== 'pending' && copyHadFocusRef.current) {
      copyHadFocusRef.current = false;
      copyButtonRef.current?.focus();
    }
  }, [copyStatus]);

  return (
    <div style={{ marginTop: '1rem' }}>
      {/* 语言选项和网络标签都按可用宽度换行，避免窄弹窗把后面的选项挤出可见区域。 */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.5rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', maxWidth: '100%', gap: '0.35rem' }}>
          <button
            type="button"
            aria-pressed={activeTab === 'curl'}
            onClick={() => setActiveTab('curl')}
            style={{
              padding: '3px 10px',
              fontSize: '0.75rem',
              borderRadius: '4px',
              border: 'none',
              cursor: 'pointer',
              background: activeTab === 'curl' ? 'var(--bg-tertiary)' : 'transparent',
              color: activeTab === 'curl' ? 'var(--accent-cyan)' : 'var(--text-muted)',
              fontWeight: activeTab === 'curl' ? 600 : 400,
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Terminal size={12} /> cURL
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'ts'}
            onClick={() => setActiveTab('ts')}
            style={{
              padding: '3px 10px',
              fontSize: '0.75rem',
              borderRadius: '4px',
              border: 'none',
              cursor: 'pointer',
              background: activeTab === 'ts' ? 'var(--bg-tertiary)' : 'transparent',
              color: activeTab === 'ts' ? 'var(--accent-cyan)' : 'var(--text-muted)',
              fontWeight: activeTab === 'ts' ? 600 : 400,
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <FileCode size={12} /> TypeScript
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'python'}
            onClick={() => setActiveTab('python')}
            style={{
              padding: '3px 10px',
              fontSize: '0.75rem',
              borderRadius: '4px',
              border: 'none',
              cursor: 'pointer',
              background: activeTab === 'python' ? 'var(--bg-tertiary)' : 'transparent',
              color: activeTab === 'python' ? 'var(--accent-cyan)' : 'var(--text-muted)',
              fontWeight: activeTab === 'python' ? 600 : 400,
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <FileCode size={12} /> Python
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'go'}
            onClick={() => setActiveTab('go')}
            style={{
              padding: '3px 10px',
              fontSize: '0.75rem',
              borderRadius: '4px',
              border: 'none',
              cursor: 'pointer',
              background: activeTab === 'go' ? 'var(--bg-tertiary)' : 'transparent',
              color: activeTab === 'go' ? 'var(--accent-cyan)' : 'var(--text-muted)',
              fontWeight: activeTab === 'go' ? 600 : 400,
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <FileCode size={12} /> Go
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'rust'}
            onClick={() => setActiveTab('rust')}
            style={{
              padding: '3px 10px',
              fontSize: '0.75rem',
              borderRadius: '4px',
              border: 'none',
              cursor: 'pointer',
              background: activeTab === 'rust' ? 'var(--bg-tertiary)' : 'transparent',
              color: activeTab === 'rust' ? 'var(--accent-cyan)' : 'var(--text-muted)',
              fontWeight: activeTab === 'rust' ? 600 : 400,
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <FileCode size={12} /> Rust
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'agent'}
            onClick={() => setActiveTab('agent')}
            style={{
              padding: '3px 10px',
              fontSize: '0.75rem',
              borderRadius: '4px',
              border: 'none',
              cursor: 'pointer',
              background: activeTab === 'agent' ? 'rgba(121, 40, 202, 0.2)' : 'transparent',
              color: activeTab === 'agent' ? '#c084fc' : 'var(--text-muted)',
              fontWeight: activeTab === 'agent' ? 600 : 400,
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Bot size={12} /> Agent Tool
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'swarm'}
            title="Local prototype example; not a published Kite SDK."
            onClick={() => setActiveTab('swarm')}
            style={{
              padding: '3px 10px',
              fontSize: '0.75rem',
              borderRadius: '4px',
              border: 'none',
              cursor: 'pointer',
              background: activeTab === 'swarm' ? 'rgba(16, 185, 129, 0.2)' : 'transparent',
              color: activeTab === 'swarm' ? 'var(--accent-emerald)' : 'var(--text-muted)',
              fontWeight: activeTab === 'swarm' ? 600 : 400,
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Bot size={12} /> Swarm DAG (local prototype)
          </button>
          <button
            type="button"
            aria-pressed={activeTab === 'channel'}
            title="Local prototype example; the example imports the Explorer's own stream-channel-router, not a published package."
            onClick={() => setActiveTab('channel')}
            style={{
              padding: '3px 10px',
              fontSize: '0.75rem',
              borderRadius: '4px',
              border: 'none',
              cursor: 'pointer',
              background: activeTab === 'channel' ? 'rgba(59, 130, 246, 0.2)' : 'transparent',
              color: activeTab === 'channel' ? '#60a5fa' : 'var(--text-muted)',
              fontWeight: activeTab === 'channel' ? 600 : 400,
              display: 'flex',
              alignItems: 'center',
              gap: '4px',
            }}
          >
            <Bot size={12} /> State Channel (local prototype)
          </button>
        </div>

        <span style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
          Kite {isTestnet ? 'Testnet (pieUSD)' : 'Mainnet (USDC.e)'}
        </span>
      </div>

      {/* Code Area */}
      {activeTab === 'curl' && (
        <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          cURL examples use Bash / POSIX shell syntax.
        </p>
      )}
      <PrototypeSnippetNotice tab={activeTab} />
      <div style={{ position: 'relative' }}>
        <pre className="code-block" style={{ margin: 0, fontSize: '0.78rem', maxHeight: '280px', overflowY: 'auto' }}>
          {activeCode}
        </pre>
        <button
          type="button"
          ref={copyButtonRef}
          onClick={() => handleCopy(activeCode)}
          disabled={copyStatus === 'pending'}
          style={{
            position: 'absolute',
            top: '8px',
            right: '8px',
            background: 'var(--bg-tertiary)',
            border: '1px solid var(--border-glass)',
            color: 'var(--text-secondary)',
            borderRadius: '4px',
            padding: '5px 8px',
            cursor: 'pointer',
            fontSize: '0.75rem',
            display: 'flex',
            alignItems: 'center',
            gap: '4px',
          }}
          title="Copy snippet"
        >
          {copyStatus === 'copied'
            ? <Check size={13} color="var(--accent-emerald)" />
            : <Copy size={13} />}
          <span aria-live="polite" style={{ color: copyStatus === 'copied' ? 'var(--accent-emerald)' : undefined }}>
            {copyStatus === 'copied' ? 'Copied'
              : copyStatus === 'failed' ? 'Copy failed'
              : copyStatus === 'pending' ? 'Copying…'
              : 'Copy'}
          </span>
        </button>
      </div>
    </div>
  );
};
