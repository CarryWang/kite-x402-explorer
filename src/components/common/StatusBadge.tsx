import React from 'react';
import type { ServiceHealthStatus } from '../../types/health.js';
import { isProbeTimestamp } from '../../types/probe.js';
import { currentLatency, healthLabels } from '../../lib/health-evidence.js';

interface StatusBadgeProps {
  health?: ServiceHealthStatus | null;
  compact?: boolean;
  onClick?: () => void;
}

export const healthColors = {
  healthy: 'var(--accent-emerald)',
  degraded: 'var(--accent-amber)',
  down: 'var(--accent-rose)',
  unavailable: 'var(--text-secondary)',
  stale: 'var(--accent-amber)',
  unprobed: 'var(--text-muted)',
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({ health, compact = false, onClick }) => {
  const status = health?.status ?? 'unprobed';
  const label = healthLabels[status];
  const color = healthColors[status];
  const latency = currentLatency(health);
  const metric = latency !== null ? latency + 'ms' :
    status === 'down' && health?.httpStatus ? 'HTTP ' + health.httpStatus : null;
  const lastChecked = health && status !== 'unprobed' && isProbeTimestamp(health.lastCheckedAt)
    ? 'Last check ' + new Date(health.lastCheckedAt).toLocaleString()
    : '';
  const tooltip = [
    metric ? label + ' (' + metric + ')' : label,
    health?.details,
    lastChecked,
  ].filter(Boolean).join('\n');

  return (
    <div
      className={'status-pill ' + status}
      title={tooltip}
      onClick={onClick}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '2px 8px',
        borderRadius: 'var(--radius-xl)', fontSize: '0.72rem', fontWeight: 600,
        background: 'color-mix(in srgb, currentColor 10%, transparent)',
        border: '1px solid color-mix(in srgb, currentColor 30%, transparent)',
        color, cursor: onClick ? 'pointer' : 'default',
      }}
    >
      <span style={{
        width: '6px', height: '6px', borderRadius: '50%', background: color,
        boxShadow: status === 'healthy' ? '0 0 8px ' + color : 'none',
      }} />
      {(!compact || latency === null) && <span>{label}</span>}
      {metric && <span style={{ fontFamily: 'var(--font-mono)', fontSize: '0.7rem' }}>{metric}</span>}
    </div>
  );
};
