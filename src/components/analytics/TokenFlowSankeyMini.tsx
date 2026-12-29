import React from 'react';

export interface FlowNode {
  label: string;
  volumePercent: number;
}

function isObservedFlow(flow: unknown): flow is FlowNode {
  if (typeof flow !== 'object' || flow === null) return false;
  const candidate = flow as Partial<FlowNode>;
  return typeof candidate.label === 'string' && candidate.label.trim().length > 0 &&
    typeof candidate.volumePercent === 'number' &&
    Number.isFinite(candidate.volumePercent) &&
    candidate.volumePercent >= 0 && candidate.volumePercent <= 100;
}

export const TokenFlowSankeyMini: React.FC<{ flows?: readonly FlowNode[] | null }> = ({ flows }) => {
  const observedFlows = (Array.isArray(flows) ? flows : []).filter(isObservedFlow);
  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4">
      <h5 className="text-xs font-semibold text-neutral-300">Token Volume Distribution</h5>
      {observedFlows.length === 0 && <p>No flow observations</p>}
      <div className="mt-3 space-y-2">
        {observedFlows.map((flow) => (
          <div key={flow.label}>
            <div className="flex justify-between text-xs text-neutral-400">
              <span>{flow.label}</span>
              <span className="font-mono text-cyan-400">{flow.volumePercent}%</span>
            </div>
            <div className="mt-1 h-1.5 w-full rounded-full bg-neutral-800 overflow-hidden">
              <div
                className="h-full bg-cyan-500 rounded-full"
                style={{ width: `${flow.volumePercent}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default TokenFlowSankeyMini;
