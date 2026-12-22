import React from 'react';
import { decodeFunctionData, toFunctionSelector, type Abi, type AbiFunction, type Hex } from 'viem';

interface ContractAbiDecoderProps {
  abi?: Abi | null;
  data?: Hex | null;
}

function findMatchingFunction(abi: Abi, data: Hex, functionName: string): AbiFunction | undefined {
  const selector = data.slice(0, 10).toLowerCase();
  const candidates = abi.filter(
    (item): item is AbiFunction => item.type === 'function' && item.name === functionName,
  );
  if (candidates.length <= 1) return candidates[0];
  return candidates.find((item) => {
    try {
      return toFunctionSelector(item).toLowerCase() === selector;
    } catch {
      return false;
    }
  }) ?? candidates[0];
}

export const ContractAbiDecoder: React.FC<ContractAbiDecoderProps> = ({ abi, data }) => {
  if (!abi?.length || !data) {
    return <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 text-xs">Decoded calldata unavailable; supply an ABI and calldata.</div>;
  }

  let decoded: { functionName: string; args?: readonly unknown[] };
  try {
    decoded = decodeFunctionData({ abi, data });
  } catch {
    return <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 text-xs">Unable to decode calldata with supplied ABI.</div>;
  }

  const args = decoded.args ?? [];
  const matchedFn = findMatchingFunction(abi, data, decoded.functionName);
  const formatValue = (value: unknown): string =>
    typeof value === 'bigint' ? value.toString() :
    typeof value === 'string' ? value :
    JSON.stringify(value, (_, item: unknown) => typeof item === 'bigint' ? item.toString() : item) ?? String(value);

  return (
    <div className="rounded-xl border border-neutral-800 bg-neutral-900/60 p-4 text-xs">
      <h4 className="font-semibold text-neutral-300 mb-2 font-mono text-[11px] text-cyan-400">Decoded call: {decoded.functionName}</h4>
      {args.length === 0 ? (
        <p className="text-neutral-500 italic">This call has no arguments.</p>
      ) : (
        <div className="space-y-1.5 font-mono">
          {args.map((value, i) => {
            const input = matchedFn?.inputs?.[i];
            const paramName = input?.name?.trim();
            const paramType = input?.type?.trim();
            const label = paramName
              ? (paramType ? `${paramName} (${paramType})` : paramName)
              : (paramType ? `Argument ${i + 1} (${paramType})` : `Argument ${i + 1}`);
            const formatted = formatValue(value);
            return (
              <div key={i} className="flex justify-between gap-2 bg-neutral-800/30 p-2 rounded">
                <span className="text-neutral-400 shrink-0">{label}:</span>
                <span className="text-neutral-200 truncate max-w-[200px]" title={formatted}>{formatted}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ContractAbiDecoder;
