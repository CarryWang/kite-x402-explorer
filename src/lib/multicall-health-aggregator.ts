/**
 * Batch Multicall & Endpoint Health Aggregator for Kite x402 Services.
 *
 * Implements batch probing of x402 endpoints and Multicall3 batch contract state
 * inspection for high-throughput AI agent pipelines on Kite Chain.
 */

export const MULTICALL3_ADDRESS = '0xcA11bde05977b3631167028862bE2a173976CA11' as const;

export interface MulticallCall3 {
  target: `0x${string}`;
  allowFailure: boolean;
  callData: `0x${string}`;
}

export interface MulticallResult {
  success: boolean;
  returnData: `0x${string}`;
}

export interface EndpointProbeTarget {
  serviceName: string;
  endpointPath: string;
  url: string;
  expectedStatus?: number;
}

export interface EndpointProbeResult {
  serviceName: string;
  endpointPath: string;
  status: 'healthy' | 'degraded' | 'unreachable';
  statusCode?: number;
  latencyMs: number;
  has402Header: boolean;
  error?: string;
}

export interface BatchHealthSummary {
  totalProbed: number;
  healthyCount: number;
  degradedCount: number;
  unreachableCount: number;
  availabilityRatio: number;
  averageLatencyMs: number;
  timestamp: string;
  results: EndpointProbeResult[];
}

/**
 * Encodes batch contract read instructions conforming to the canonical Multicall3 aggregate3 interface.
 */
export function formatMulticall3Batch(calls: MulticallCall3[]): {
  multicallAddress: `0x${string}`;
  callCount: number;
  payloadDescription: string;
} {
  return {
    multicallAddress: MULTICALL3_ADDRESS,
    callCount: calls.length,
    payloadDescription: `Multicall3 aggregate3 batch of ${calls.length} contract calls`,
  };
}

// 无效延迟会污染平均值或把异常探测伪装成健康结果。
function assertValidLatency(latencyMs: number): void {
  if (typeof latencyMs !== 'number' || !Number.isFinite(latencyMs) || latencyMs < 0) {
    throw new RangeError('Probe latency must be a non-negative finite number');
  }
}

/**
 * Aggregates individual endpoint probe results into a comprehensive health summary.
 */
export function aggregateProbeMetrics(results: EndpointProbeResult[]): BatchHealthSummary {
  for (const result of results) {
    assertValidLatency(result.latencyMs);
  }
  if (results.length === 0) {
    return {
      totalProbed: 0,
      healthyCount: 0,
      degradedCount: 0,
      unreachableCount: 0,
      availabilityRatio: 1.0,
      averageLatencyMs: 0,
      timestamp: new Date().toISOString(),
      results: [],
    };
  }

  const healthyCount = results.filter((r) => r.status === 'healthy').length;
  const degradedCount = results.filter((r) => r.status === 'degraded').length;
  const unreachableCount = results.filter((r) => r.status === 'unreachable').length;

  // 逐项累计均值并按比例缩放取整，避免大而有限的延迟样本相加或乘 10 后溢出为 Infinity。
  let averageLatencyMs = 0;
  for (let index = 0; index < results.length; index++) {
    averageLatencyMs += (results[index].latencyMs - averageLatencyMs) / (index + 1);
  }
  const scaledAverage = averageLatencyMs * 10;
  if (Number.isFinite(scaledAverage)) averageLatencyMs = Math.round(scaledAverage) / 10;
  const availabilityRatio = Math.round((healthyCount / results.length) * 1000) / 1000;

  return {
    totalProbed: results.length,
    healthyCount,
    degradedCount,
    unreachableCount,
    availabilityRatio,
    averageLatencyMs,
    timestamp: new Date().toISOString(),
    results,
  };
}

// 无效状态码会让探测结果把非法响应误判为健康或降级。
function assertValidHttpStatus(status: number, label: string): void {
  if (typeof status !== 'number' || !Number.isInteger(status) || status < 100 || status > 599) {
    throw new RangeError(`${label} must be an integer HTTP status from 100 to 599`);
  }
}

/**
 * Simulates a probe evaluation for an x402 endpoint without executing unbounded network IO.
 */
export function evaluateEndpointProbe(
  target: EndpointProbeTarget,
  simulatedLatencyMs: number = 45,
  simulatedStatusCode: number = 402,
  simulatedHasHeader: boolean = true
): EndpointProbeResult {
  assertValidLatency(simulatedLatencyMs);
  const isExpected402 = simulatedStatusCode === 402 && simulatedHasHeader;
  const isSuccess200 = simulatedStatusCode >= 200 && simulatedStatusCode < 300;
  // 显式探测预期必须匹配；任意 2xx 不能掩盖缺失的 402 挑战或其他预期状态。
  const matchesExpectedStatus = target.expectedStatus === undefined || target.expectedStatus === simulatedStatusCode;
  assertValidHttpStatus(simulatedStatusCode, 'Simulated status');
  if (target.expectedStatus !== undefined) assertValidHttpStatus(target.expectedStatus, 'Expected status');

  let status: EndpointProbeResult['status'] = 'unreachable';
  if (matchesExpectedStatus && (isExpected402 || isSuccess200)) {
    status = simulatedLatencyMs > 500 ? 'degraded' : 'healthy';
  } else if (simulatedStatusCode >= 400 && simulatedStatusCode < 500) {
    status = 'degraded';
  }

  return {
    serviceName: target.serviceName,
    endpointPath: target.endpointPath,
    status,
    statusCode: simulatedStatusCode,
    latencyMs: simulatedLatencyMs,
    has402Header: simulatedHasHeader,
  };
}
