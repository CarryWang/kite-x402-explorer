import React, { useState, useMemo } from 'react';
import { ClipboardCopyButton } from './ClipboardCopyButton.js';
import type {
  ServiceManifest,
  ServiceCategory,
  ServiceStatus,
  HttpMethod,
  ServiceEndpoint,
} from '../../types/service.js';
import { validateSubmission } from '../../lib/registry-submission.js';
import type { ValidationResult } from '../../services/schema-validator.js';
import { dumpManifestToYaml } from '../../services/manifest-loader.js';
import { baseUrlRequired, withBaseUrl } from '../../lib/base-url.js';
import { BaseUrlField } from './BaseUrlField.js';
import { PRSubmissionModal } from './PRSubmissionModal.js';
import { ExampleRequestField } from './ExampleRequestField.js';
import { exampleRequestRequired, formatExampleRequest } from '../../lib/example-request.js';
import { nextBuilderEndpointPath } from '../../lib/builder-endpoint-path.js';
import {
  FileCode,
  Download,
  Plus,
  Trash2,
  Sparkles,
  GitPullRequest,
  CheckCircle2,
  AlertTriangle,
  Play,
  Layers,
} from 'lucide-react';
import { draftSnapshot, useBuilderDraft } from '../../lib/builder-draft.js';

/** Submit button that stays disabled until the manifest passes the official schema. */
export const SubmitPrButton: React.FC<{
  validation: ValidationResult;
  onSubmit: () => void;
}> = ({ validation, onSubmit }) => {
  const issueCount = validation.errors.length;
  return (
    <button
      className="btn btn-primary"
      onClick={onSubmit}
      disabled={!validation.valid}
      aria-disabled={!validation.valid}
      title={validation.valid ? undefined : `Fix ${issueCount} schema issue(s) before submitting`}
      style={{
        fontSize: '0.82rem',
        padding: '0.6rem 1rem',
        ...(validation.valid ? {} : { opacity: 0.5, cursor: 'not-allowed' }),
      }}
    >
      <GitPullRequest size={14} />
      <span>{validation.valid ? 'Submit PR to Kite' : `Fix ${issueCount} issue(s) to submit`}</span>
    </button>
  );
};

/** Starts a service.yaml download without revoking the object URL before the transfer starts. */
export function downloadManifestYaml(yamlContent: string): void {
  const blob = new Blob([yamlContent], { type: 'text/yaml' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'service.yaml';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Keep the object URL alive until the browser has begun reading the download.
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

interface ManifestBuilderViewProps {
  onTestInPlayground: (manifest: ServiceManifest) => void;
  onAddToDirectory?: (manifest: ServiceManifest) => void;
}

const providerLabel: React.CSSProperties = {
  display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600,
};
const providerControl: React.CSSProperties = {
  width: '100%', padding: '0.5rem 0.75rem', background: 'var(--bg-secondary)',
  border: '1px solid var(--border-glass)', borderRadius: 'var(--radius-md)',
  color: 'var(--text-primary)', fontSize: '0.82rem',
};

const ALL_CATEGORIES: { id: ServiceCategory; label: string }[] = [
  { id: 'ai', label: 'AI & ML' },
  { id: 'data', label: 'Data & Analytics' },
  { id: 'finance', label: 'DeFi & Finance' },
  { id: 'search', label: 'Search & Scrape' },
  { id: 'weather', label: 'Weather & Climate' },
  { id: 'web', label: 'Web Services' },
  { id: 'geo', label: 'Geolocation' },
  { id: 'messaging', label: 'Messaging' },
  { id: 'media', label: 'Media' },
  { id: 'shopping', label: 'Shopping' },
  { id: 'other', label: 'Other' },
];

const TEMPLATES: Record<string, { label: string; data: ServiceManifest }> = {
  ai: {
    label: 'AI Reasoning & LLM Agent',
    data: {
      schema: 1,
      name: 'agent-reasoning-engine',
      display_name: 'Autonomous Reasoning & Decision Engine',
      description: 'High-throughput LLM reasoning microservice designed for multi-agent consensus and structured tool execution.',
      maintainer: {
        github: 'agent-matrix',
        contact: 'dev@agentmatrix.xyz',
      },
      status: 'testnet',
      base_url: 'https://reasoning.sandbox.gokite.ai',
      network: 'eip155:2368',
      pay_to: '0x1111111111111111111111111111111111111111',
      upstream: {
        name: 'DeepSeek & Anthropic Inference Gateway',
        url: 'https://api.inference.internal',
        requires_api_key: true,
      },
      categories: ['ai', 'data'],
      tags: ['llm', 'reasoning', 'agent-tool', 'inference'],
      source: 'typescript-express',
      endpoints: [
        {
          method: 'POST',
          path: '/v1/agent/solve',
          summary: 'Submit a complex multi-step reasoning problem and receive verified execution tree.',
          price_usd: '0.005',
          example_request: {
            body: {
              task: 'Analyze arbitrage opportunities between DEX pools and bridge liquidity.',
              max_depth: 3,
            },
          },
          pitfalls: ['Ensure task description is under 4000 characters.'],
        },
      ],
    },
  },
  finance: {
    label: 'DeFi Liquidity & Risk Oracle',
    data: {
      schema: 1,
      name: 'kite-liquidity-oracle',
      display_name: 'Real-Time DEX Liquidity & Slippage Oracle',
      description: 'Sub-second pool depth, swap impact simulation, and impermanent loss risk metrics across EVM decentralized exchanges.',
      maintainer: {
        github: 'defi-sentinel',
        contact: 'oracle@defisentinel.io',
      },
      status: 'live',
      base_url: 'https://oracle.gokite.ai',
      network: 'eip155:2366',
      pay_to: '0x7aB6f3ed87C42eF0aDb67Ed95090f8bF5240149e',
      upstream: {
        name: 'Sentinel Liquidity Graph Node',
        url: 'https://api.liquidity-node.internal',
        requires_api_key: false,
      },
      categories: ['finance', 'data'],
      tags: ['defi', 'oracle', 'dex', 'slippage'],
      source: 'go-gin',
      endpoints: [
        {
          method: 'GET',
          path: '/v1/pool/depth',
          summary: 'Query instantaneous liquidity orderbook depth and price impact for targeted token pairs.',
          price_usd: '0.002',
          example_request: {
            query: {
              tokenA: '0x7aB6f3ed87C42eF0aDb67Ed95090f8bF5240149e',
              tokenB: '0x0000000000000000000000000000000000000000',
              amountUsd: '50000',
            },
          },
        },
      ],
    },
  },
  blank: {
    label: 'Blank Clean Manifest',
    data: {
      schema: 1,
      name: 'my-custom-service',
      display_name: 'My Custom x402 Service',
      description: 'A dedicated micropayment-enabled HTTP service running on the Kite blockchain with x402 headers.',
      maintainer: {
        github: 'my-github-username',
      },
      status: 'draft',
      network: 'eip155:2368',
      pay_to: '0x0000000000000000000000000000000000000000',
      upstream: {
        name: 'My Upstream API',
        url: 'https://api.example.com',
      },
      categories: ['web'],
      tags: ['api', 'x402'],
      endpoints: [
        {
          method: 'GET',
          path: '/v1/resource',
          summary: 'Retrieve authenticated paid resource response settled via Kite blockchain micropayments.',
          price_usd: '0.001',
        },
      ],
    },
  },
};

export const ManifestBuilderView: React.FC<ManifestBuilderViewProps> = ({
  onTestInPlayground,
  onAddToDirectory,
}) => {
  const exampleEditors = React.useRef<(HTMLTextAreaElement | null)[]>([]);
  const [formData, setFormData, preset, applyPreset] = useBuilderDraft(TEMPLATES.ai.data);
  // Preserve separators and the caret while the manifest stores individual tags.
  const [tagText, setTagText] = useState(() => formData.tags?.join(', ') ?? '');
  // Keep unfinished JSON with its editor across deletions and path edits, outside service.yaml.
  const [endpointKeys, setEndpointKeys] = useState(() => formData.endpoints.map((_, index) => index));
  const nextEndpointKey = React.useRef(endpointKeys.length);
  const addEndpointButton = React.useRef<HTMLButtonElement>(null);
  const removeEndpointButtons = React.useRef(new Map<number, HTMLButtonElement>());
  const [isPrModalOpen, setIsPrModalOpen] = useState(false);

  // Convert current form data to YAML
  const yamlContent = useMemo(() => {
    try {
      return dumpManifestToYaml(formData);
    } catch {
      return '// YAML serialization error';
    }
  }, [formData]);

  // Live schema validation
  const validationResult = useMemo(() => {
    return validateSubmission(formData);
  }, [formData]);

  // 实例前缀让可见标签始终关联本表单字段；增删端点后不能指向另一行。
  const formId = React.useId();

  const handleApplyTemplate = (key: string) => {
    const template = TEMPLATES[key];
    if (!template) return;

    // Unfinished JSON and tag separators can differ from the serialized manifest.
    const edited = tagText !== (preset.tags?.join(', ') ?? '') ||
      draftSnapshot(formData) !== draftSnapshot(preset) ||
      formData.endpoints.some((endpoint, index) => {
        const editor = exampleEditors.current[index];
        return editor && editor.value !== formatExampleRequest(endpoint.example_request);
      });
    if (edited && !window.confirm(`Replace your draft with the "${template.label}" preset? Your current edits will be lost.`)) {
      return;
    }

    setTagText(template.data.tags?.join(', ') ?? '');
    setEndpointKeys(template.data.endpoints.map(() => nextEndpointKey.current++));
    applyPreset(template.data);
  };

  const handleDownloadYaml = () => {
    downloadManifestYaml(yamlContent);
  };

  // Endpoint helpers
  const pendingPathFocus = React.useRef<number | null>(null);
  const handleAddEndpoint = () => {
    const key = nextEndpointKey.current++;
    pendingPathFocus.current = key;
    setEndpointKeys(keys => [...keys, key]);
    setFormData((prev) => {
      // 与实际追加使用同一份最新表单，避免按旧数量生成已占用路径。
      const newEp: ServiceEndpoint = {
        method: 'GET',
        path: nextBuilderEndpointPath(prev.endpoints),
        summary: 'Endpoint summary describing operation output and expected behavior.',
        price_usd: '0.001',
      };
      return { ...prev, endpoints: [...prev.endpoints, newEp] };
    });
  };

  const handleRemoveEndpoint = (index: number, restoreFocus: boolean) => {
    if (formData.endpoints.length <= 1) return;
    if (restoreFocus) {
      // 用稳定的端点键找到删除后仍在页面上的相邻按钮。
      const neighborKey = endpointKeys[index + 1] ?? endpointKeys[index - 1];
      const neighborButton = formData.endpoints.length > 2
        ? removeEndpointButtons.current.get(neighborKey)
        : undefined;
      (neighborButton ?? addEndpointButton.current)?.focus();
    }
    setEndpointKeys(keys => keys.filter((_, i) => i !== index));
    setFormData((prev) => ({
      ...prev,
      endpoints: prev.endpoints.filter((_, i) => i !== index),
    }));
  };

  const handleUpdateEndpoint = (
    index: number,
    field: keyof ServiceEndpoint,
    value: string | HttpMethod
  ) => {
    setFormData((prev) => {
      const updated = [...prev.endpoints];
      updated[index] = {
        ...updated[index],
        [field]: value,
      };
      return { ...prev, endpoints: updated };
    });
  };

  // An absent example_request is removed from the endpoint, not written as null.
  const handleUpdateExampleRequest = (index: number, value: ServiceEndpoint['example_request']) => {
    setFormData((prev) => {
      const updated = [...prev.endpoints];
      const { example_request: _previous, ...rest } = updated[index];
      updated[index] = value === undefined ? rest : { ...rest, example_request: value };
      return { ...prev, endpoints: updated };
    });
  };

  const handlePitfalls = (index: number, text: string) => {
    const pitfalls = text.split('\n').map(line => line.trim()).filter(Boolean);
    setFormData(prev => {
      const endpoints = [...prev.endpoints];
      const { pitfalls: _previous, ...rest } = endpoints[index];
      endpoints[index] = pitfalls.length ? { ...rest, pitfalls } : rest;
      return { ...prev, endpoints };
    });
  };

  const handleTags = (text: string) => {
    setTagText(text);
    const tags = text.split(',').map(tag => tag.trim()).filter(Boolean);
    setFormData(({ tags: _previous, ...rest }) => tags.length ? { ...rest, tags } : rest);
  };

  const handleToggleCategory = (cat: ServiceCategory) => {
    setFormData((prev) => {
      const exists = prev.categories.includes(cat);
      if (exists) {
        if (prev.categories.length <= 1) return prev; // min 1
        return { ...prev, categories: prev.categories.filter((c) => c !== cat) };
      } else {
        if (prev.categories.length >= 3) return prev; // max 3
        return { ...prev, categories: [...prev.categories, cat] };
      }
    });
  };

  return (
    <div style={{ maxWidth: '1280px', margin: '0 auto' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '1rem',
          marginBottom: '2rem',
        }}
      >
        <div>
          <div className="hero-tag" style={{ display: 'inline-flex', marginBottom: '0.5rem' }}>
            <FileCode size={13} style={{ marginRight: '6px' }} />
            Kite x402 Registry Tooling
          </div>
          <h2 style={{ fontFamily: 'var(--font-display)', fontSize: '2rem', fontWeight: 800 }}>
            Service Manifest <span>Visual Builder</span>
          </h2>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.92rem', maxWidth: '640px' }}>
            Build, lint, and validate production-ready <code>service.yaml</code> manifests conforming to the official Kite Schema. Export directly to GitHub Pull Requests or test immediately in the interactive playground.
          </p>
        </div>

        {/* Template Selector */}
        <div
          className="builder-preset-toolbar"
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border-glass)',
            borderRadius: 'var(--radius-md)',
            padding: '0.6rem 0.85rem',
            display: 'flex',
            alignItems: 'center',
            gap: '0.6rem',
          }}
        >
          <Sparkles size={15} color="var(--accent-cyan)" />
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 600 }}>PRESETS:</span>
          {Object.entries(TEMPLATES).map(([key, tpl]) => (
            <button
              key={key}
              onClick={() => handleApplyTemplate(key)}
              style={{
                background: 'var(--bg-tertiary)',
                border: '1px solid var(--border-glass)',
                color: 'var(--text-primary)',
                padding: '4px 10px',
                borderRadius: 'var(--radius-sm)',
                fontSize: '0.75rem',
                cursor: 'pointer',
              }}
            >
              {tpl.label.split(' ')[0]}
            </button>
          ))}
        </div>
      </div>

      {/* 布局规则仅作用于Builder；窄屏字段与工具按钮必须留在内容区内。 */}
      <div
        className="builder-layout-columns"
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(480px, 1fr))',
          gap: '1.5rem',
          alignItems: 'start',
        }}
      >
        {/* Left Column: Interactive Form */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Card 1: Core Identifiers */}
          <div className="glass-card builder-identity-card" style={{ padding: '1.25rem' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Layers size={16} color="var(--accent-cyan)" />
              1. Identity & Metadata
            </h3>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }}>
              <div>
                <label htmlFor={`${formId}-slug`} style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
                  SERVICE SLUG (DIRECTORY NAME) *
                </label>
                <input id={`${formId}-slug`}
                  type="text"
                  value={formData.name}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      name: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''),
                    })
                  }
                  placeholder="e.g. agent-weather-engine"
                  style={{
                    width: '100%',
                    padding: '0.5rem 0.75rem',
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-glass)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontFamily: 'var(--font-mono)',
                    fontSize: '0.82rem',
                  }}
                />
                <span style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                  Pattern: ^[a-z0-9][a-z0-9-]{'{1,63}'}$
                </span>
              </div>

              <div>
                <label htmlFor={`${formId}-display-name`} style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
                  DISPLAY NAME *
                </label>
                <input id={`${formId}-display-name`}
                  type="text"
                  value={formData.display_name}
                  onChange={(e) => setFormData({ ...formData, display_name: e.target.value })}
                  placeholder="e.g. Agent Weather Engine"
                  style={{
                    width: '100%',
                    padding: '0.5rem 0.75rem',
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-glass)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                  }}
                />
              </div>
            </div>

            <div style={{ marginBottom: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.3rem' }}>
                <label htmlFor={`${formId}-description`} style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                  DESCRIPTION * (20 - 500 characters)
                </label>
                <span
                  style={{
                    fontSize: '0.7rem',
                    color: formData.description.length < 20 || formData.description.length > 500 ? 'var(--accent-rose)' : 'var(--text-muted)',
                  }}
                >
                  {formData.description.length}/500 chars
                </span>
              </div>
              <textarea id={`${formId}-description`}
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="High-resolution, real-time data or LLM agent tool tailored for autonomous agents..."
                rows={3}
                style={{
                  width: '100%',
                  padding: '0.5rem 0.75rem',
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-glass)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-primary)',
                  fontSize: '0.82rem',
                  resize: 'vertical',
                }}
              />
            </div>

            {/* Categories */}
            <div>
              <label id={`${formId}-categories-label`} style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.4rem', fontWeight: 600 }}>
                CATEGORIES * (Select 1 to 3)
              </label>
              <div role="group" aria-labelledby={`${formId}-categories-label`} style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                {ALL_CATEGORIES.map((cat) => {
                  const selected = formData.categories.includes(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => handleToggleCategory(cat.id)}
                      style={{
                        padding: '3px 8px',
                        borderRadius: 'var(--radius-xl)',
                        fontSize: '0.72rem',
                        fontWeight: 600,
                        border: selected ? '1px solid var(--accent-cyan)' : '1px solid var(--border-glass)',
                        background: selected ? 'rgba(0, 245, 255, 0.15)' : 'var(--bg-secondary)',
                        color: selected ? 'var(--accent-cyan)' : 'var(--text-secondary)',
                        cursor: 'pointer',
                      }}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div style={{ marginTop: '1rem' }}>
              <label htmlFor={`${formId}-tags`} style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
                Search tags
              </label>
              <input
                id={`${formId}-tags`}
                aria-describedby={`${formId}-tags-help`}
                aria-invalid={validationResult.errors.some(error => error.path === '/tags' || error.path.startsWith('/tags/'))}
                type="text"
                value={tagText}
                onChange={event => handleTags(event.target.value)}
                placeholder="weather, sea-level"
                style={{
                  width: '100%', padding: '0.5rem 0.75rem', background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-glass)', borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-primary)', fontSize: '0.82rem',
                }}
              />
              <small id={`${formId}-tags-help`} style={{ color: 'var(--text-muted)' }}>
                Up to 10 comma-separated tags. Use 2–30 lowercase letters, digits or hyphens per tag.
              </small>
            </div>
          </div>

          {/* Card 2: Network & Settlement Economics */}
          <div className="glass-card builder-network-card" style={{ padding: '1.25rem' }}>
            <h3 style={{ fontSize: '1rem', fontWeight: 700, marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <CheckCircle2 size={16} color="var(--accent-emerald)" />
              2. Blockchain Network & Pay-To Wallet
            </h3>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem', marginBottom: '1rem' }}>
              <div>
                <label htmlFor={`${formId}-status`} style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
                  STATUS
                </label>
                <select id={`${formId}-status`}
                  value={formData.status}
                  onChange={(e) => setFormData({ ...formData, status: e.target.value as ServiceStatus })}
                  style={{
                    width: '100%',
                    padding: '0.5rem',
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-glass)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                  }}
                >
                  <option value="testnet">testnet (Kite Testnet eip155:2368)</option>
                  <option value="live">live (Kite Mainnet eip155:2366)</option>
                  <option value="draft">draft</option>
                </select>
              </div>

              <div>
                <label htmlFor={`${formId}-network`} style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
                  TARGET NETWORK
                </label>
                <select id={`${formId}-network`}
                  value={formData.network}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      network: e.target.value as 'eip155:2366' | 'eip155:2368',
                    })
                  }
                  style={{
                    width: '100%',
                    padding: '0.5rem',
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-glass)',
                    borderRadius: 'var(--radius-sm)',
                    color: 'var(--text-primary)',
                    fontSize: '0.82rem',
                  }}
                >
                  <option value="eip155:2368">eip155:2368 (Kite Testnet - pieUSD)</option>
                  <option value="eip155:2366">eip155:2366 (Kite Mainnet - USDC.e)</option>
                </select>
              </div>
            </div>

            <div style={{ marginBottom: '1rem' }}>
              <label htmlFor={`${formId}-pay-to`} style={{ display: 'block', fontSize: '0.75rem', color: 'var(--text-muted)', marginBottom: '0.3rem', fontWeight: 600 }}>
                PAY-TO ADDRESS * (EVM Address receiving micropayments)
              </label>
              <input id={`${formId}-pay-to`}
                type="text"
                value={formData.pay_to}
                onChange={(e) => setFormData({ ...formData, pay_to: e.target.value as `0x${string}` })}
                placeholder="0x..."
                style={{
                  width: '100%',
                  padding: '0.5rem 0.75rem',
                  background: 'var(--bg-secondary)',
                  border: '1px solid var(--border-glass)',
                  borderRadius: 'var(--radius-sm)',
                  color: 'var(--text-code)',
                  fontFamily: 'var(--font-mono)',
                  fontSize: '0.82rem',
                }}
              />
            </div>

            <BaseUrlField
              value={formData.base_url}
              required={baseUrlRequired(formData.status)}
              onChange={(text) => setFormData((prev) => withBaseUrl(prev, text))}
            />

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
              <div>
                <label htmlFor={`${formId}-maintainer`} style={providerLabel}>MAINTAINER GITHUB USERNAME *</label>
                <input
                  id={`${formId}-maintainer`}
                  value={formData.maintainer.github}
                  onChange={(e) => setFormData({
                    ...formData, maintainer: { ...formData.maintainer, github: e.target.value },
                  })}
                  placeholder="gokite-ai"
                  style={providerControl}
                />
              </div>
              <div>
                <label htmlFor={`${formId}-contact`} style={providerLabel}>MAINTAINER CONTACT EMAIL (optional)</label>
                <input
                  id={`${formId}-contact`}
                  type="email"
                  value={formData.maintainer.contact ?? ''}
                  onChange={(e) => {
                    const maintainer = { ...formData.maintainer };
                    if (e.target.value) maintainer.contact = e.target.value;
                    else delete maintainer.contact;
                    setFormData({ ...formData, maintainer });
                  }}
                  placeholder="team@example.org"
                  style={providerControl}
                />
              </div>
              <div>
                <label htmlFor={`${formId}-upstream-name`} style={providerLabel}>UPSTREAM NAME *</label>
                <input
                  id={`${formId}-upstream-name`}
                  value={formData.upstream.name}
                  onChange={(e) => setFormData({
                    ...formData, upstream: { ...formData.upstream, name: e.target.value },
                  })}
                  style={providerControl}
                />
              </div>
              <div>
                <label htmlFor={`${formId}-upstream`} style={providerLabel}>UPSTREAM API URL * (https://...)</label>
                <input
                  id={`${formId}-upstream`}
                  value={formData.upstream.url}
                  onChange={(e) => setFormData({
                    ...formData, upstream: { ...formData.upstream, url: e.target.value },
                  })}
                  placeholder="https://api.example.com"
                  style={providerControl}
                />
              </div>
              <div>
                <label htmlFor={`${formId}-requires-key`} style={providerLabel}>UPSTREAM REQUIRES API KEY</label>
                <select
                  id={`${formId}-requires-key`}
                  value={formData.upstream.requires_api_key?.toString() ?? ''}
                  onChange={(e) => {
                    const upstream = { ...formData.upstream };
                    if (e.target.value === '') delete upstream.requires_api_key;
                    else upstream.requires_api_key = e.target.value === 'true';
                    setFormData({ ...formData, upstream });
                  }}
                  style={providerControl}
                >
                  <option value="">Unspecified</option>
                  <option value="true">Yes</option>
                  <option value="false">No</option>
                </select>
              </div>
              <div>
                <label htmlFor={`${formId}-terms`} style={providerLabel}>UPSTREAM TERMS URL (optional)</label>
                <input
                  id={`${formId}-terms`}
                  type="url"
                  value={formData.upstream.terms_url ?? ''}
                  onChange={(e) => {
                    const upstream = { ...formData.upstream };
                    if (e.target.value) upstream.terms_url = e.target.value;
                    else delete upstream.terms_url;
                    setFormData({ ...formData, upstream });
                  }}
                  placeholder="https://example.org/terms"
                  style={providerControl}
                />
              </div>
            </div>
          </div>

          {/* Card 3: Endpoints Definition */}
          <div className="glass-card" style={{ padding: '1.25rem' }}>
            <div className="builder-card-toolbar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
              <h3 style={{ fontSize: '1rem', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <FileCode size={16} color="var(--accent-purple)" />
                3. Endpoints ({formData.endpoints.length})
              </h3>
              <button
                type="button"
                className="btn btn-secondary"
                ref={addEndpointButton}
                onClick={handleAddEndpoint}
                style={{ fontSize: '0.75rem', padding: '0.35rem 0.65rem' }}
              >
                <Plus size={13} /> Add Endpoint
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              {formData.endpoints.map((ep, idx) => (
                <div
                  className="builder-endpoint"
                  key={endpointKeys[idx]}
                  role="group"
                  aria-label={`Endpoint ${idx + 1}`}
                  style={{
                    background: 'var(--bg-secondary)',
                    border: '1px solid var(--border-glass)',
                    borderRadius: 'var(--radius-md)',
                    padding: '0.85rem',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                      <select aria-label="HTTP method"
                        value={ep.method}
                        onChange={(e) => handleUpdateEndpoint(idx, 'method', e.target.value as HttpMethod)}
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-glass)',
                          color: ep.method === 'GET' ? 'var(--accent-emerald)' : 'var(--accent-amber)',
                          fontWeight: 700,
                          fontSize: '0.78rem',
                          borderRadius: 'var(--radius-sm)',
                          padding: '2px 6px',
                        }}
                      >
                        <option value="GET">GET</option>
                        <option value="POST">POST</option>
                        <option value="PUT">PUT</option>
                        <option value="PATCH">PATCH</option>
                        <option value="DELETE">DELETE</option>
                      </select>

                      <input aria-label="Endpoint path"
                        ref={input => {
                          if (!input || pendingPathFocus.current !== endpointKeys[idx]) return;
                          pendingPathFocus.current = null;
                          input.focus();
                          input.select();
                        }}
                        type="text"
                        value={ep.path}
                        onChange={(e) => handleUpdateEndpoint(idx, 'path', e.target.value)}
                        placeholder="/v1/resource"
                        style={{
                          background: 'var(--bg-card)',
                          border: '1px solid var(--border-glass)',
                          color: 'var(--text-code)',
                          fontFamily: 'var(--font-mono)',
                          fontSize: '0.82rem',
                          borderRadius: 'var(--radius-sm)',
                          padding: '2px 8px',
                          width: '220px',
                        }}
                      />
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                        <label htmlFor={`${formId}-endpoint-${idx}-price`} style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>Price USD:</label>
                        <input id={`${formId}-endpoint-${idx}-price`}
                          type="text"
                          value={ep.price_usd}
                          onChange={(e) => handleUpdateEndpoint(idx, 'price_usd', e.target.value)}
                          placeholder="0.001"
                          style={{
                            background: 'var(--bg-card)',
                            border: '1px solid var(--border-glass)',
                            color: 'var(--accent-cyan)',
                            fontFamily: 'var(--font-mono)',
                            fontSize: '0.78rem',
                            borderRadius: 'var(--radius-sm)',
                            padding: '2px 6px',
                            width: '70px',
                          }}
                        />
                      </div>

                      {formData.endpoints.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove endpoint ${idx + 1}`}
                          ref={button => {
                            const key = endpointKeys[idx];
                            if (button) removeEndpointButtons.current.set(key, button);
                            else removeEndpointButtons.current.delete(key);
                          }}
                          onClick={event => handleRemoveEndpoint(idx, event.detail === 0)}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: 'var(--accent-rose)',
                            cursor: 'pointer',
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <input aria-label="Endpoint summary"
                      type="text"
                      value={ep.summary}
                      onChange={(e) => handleUpdateEndpoint(idx, 'summary', e.target.value)}
                      placeholder="Summary describing what this endpoint returns (10-200 chars)..."
                      style={{
                        width: '100%',
                        background: 'var(--bg-card)',
                        border: '1px solid var(--border-glass)',
                        color: 'var(--text-primary)',
                        fontSize: '0.78rem',
                        borderRadius: 'var(--radius-sm)',
                        padding: '4px 8px',
                      }}
                    />
                    <label htmlFor={`${formId}-endpoint-${idx}-pitfalls`} style={providerLabel}>
                      Endpoint pitfalls
                    </label>
                    <textarea
                      id={`${formId}-endpoint-${idx}-pitfalls`}
                      aria-describedby={`${formId}-endpoint-${idx}-pitfalls-help`}
                      defaultValue={ep.pitfalls?.join('\n') ?? ''}
                      onChange={event => handlePitfalls(idx, event.target.value)}
                      rows={2}
                      style={{
                        width: '100%', resize: 'vertical', background: 'var(--bg-card)',
                        border: '1px solid var(--border-glass)', color: 'var(--text-primary)',
                        fontSize: '0.78rem', borderRadius: 'var(--radius-sm)', padding: '4px 8px',
                      }}
                    />
                    <small id={`${formId}-endpoint-${idx}-pitfalls-help`} style={{ color: 'var(--text-muted)' }}>
                      Optional. One per line, up to 200 characters each.
                    </small>
                    <ExampleRequestField
                      editorRef={editor => { exampleEditors.current[idx] = editor; }}
                      draftKey={ep}
                      value={ep.example_request}
                      required={exampleRequestRequired(formData.status)}
                      onChange={(value) => handleUpdateExampleRequest(idx, value)}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Live YAML Preview & Actions */}
        <div style={{ position: 'sticky', top: '5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Validation Status Card */}
          <div
            style={{
              background: validationResult.valid ? 'rgba(16, 185, 129, 0.08)' : 'rgba(244, 63, 94, 0.08)',
              border: validationResult.valid ? '1px solid rgba(16, 185, 129, 0.3)' : '1px solid rgba(244, 63, 94, 0.3)',
              borderRadius: 'var(--radius-md)',
              padding: '1rem',
            }}
          >
            <div className="builder-card-toolbar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                {validationResult.valid ? (
                  <CheckCircle2 size={18} color="var(--accent-emerald)" />
                ) : (
                  <AlertTriangle size={18} color="var(--accent-rose)" />
                )}
                <strong style={{ fontSize: '0.9rem', color: validationResult.valid ? 'var(--accent-emerald)' : 'var(--accent-rose)' }}>
                  {validationResult.valid ? 'Schema Valid (PR Ready)' : 'Validation Discrepancies'}
                </strong>
              </div>

              <span className={`badge ${validationResult.valid ? 'badge-emerald' : 'badge-rose'}`}>
                {validationResult.valid ? 'service.schema.json ✓' : `${validationResult.errors.length} Issue(s)`}
              </span>
            </div>

            {!validationResult.valid && (
              <div style={{ marginTop: '0.5rem', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                {validationResult.errors.map((err, i) => (
                  <div
                    key={i}
                    style={{
                      fontSize: '0.75rem',
                      color: 'var(--text-secondary)',
                      fontFamily: 'var(--font-mono)',
                      background: 'rgba(0,0,0,0.2)',
                      padding: '3px 8px',
                      borderRadius: '4px',
                    }}
                  >
                    <span style={{ color: 'var(--accent-rose)', marginRight: '6px' }}>{err.path || 'root'}:</span>
                    <span>{err.message}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* YAML Viewer */}
          <div className="glass-card" style={{ padding: '1rem', display: 'flex', flexDirection: 'column' }}>
            <div className="builder-card-toolbar" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                <FileCode size={16} color="var(--accent-cyan)" />
                <span style={{ fontSize: '0.85rem', fontWeight: 700 }}>Generated service.yaml</span>
              </div>

              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <ClipboardCopyButton text={yamlContent} label="Copy" style={{ fontSize: '0.72rem', padding: '3px 8px' }} />
                <button
                  className="btn btn-secondary"
                  onClick={handleDownloadYaml}
                  style={{ fontSize: '0.72rem', padding: '3px 8px' }}
                >
                  <Download size={12} /> Download
                </button>
              </div>
            </div>

            <pre
              className="code-block"
              style={{
                fontSize: '0.75rem',
                maxHeight: '440px',
                overflowY: 'auto',
                padding: '1rem',
                margin: 0,
              }}
            >
              {yamlContent}
            </pre>
          </div>

          {/* Action Execution Bar */}
          <div className="builder-action-grid" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <button
              className="btn btn-secondary"
              onClick={() => {
                if (onAddToDirectory) {
                  onAddToDirectory(formData);
                }
                onTestInPlayground(formData);
              }}
              style={{ fontSize: '0.82rem', padding: '0.6rem 1rem' }}
              title="Test this draft manifest in the interactive playground right now"
            >
              <Play size={14} />
              <span>Simulate in Playground</span>
            </button>

            <SubmitPrButton validation={validationResult} onSubmit={() => setIsPrModalOpen(true)} />
          </div>
        </div>
      </div>

      {/* PR Submission Guide Modal */}
      <PRSubmissionModal
        isOpen={isPrModalOpen}
        onClose={() => setIsPrModalOpen(false)}
        manifest={formData}
        yamlContent={yamlContent}
      />
    </div>
  );
};
