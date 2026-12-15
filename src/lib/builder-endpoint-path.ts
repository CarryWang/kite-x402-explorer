import type { ServiceEndpoint } from '../types/service.js';

/** 自动新建端点使用未占用的路径；已有路由（含不同方法和手工重复）不改写。 */
export function nextBuilderEndpointPath(endpoints: readonly Pick<ServiceEndpoint, 'path'>[]): string {
  const occupied = new Set(endpoints.map((endpoint) => endpoint.path));
  // 保留常规数量编号；删除中间项或手工改名后，继续跳过仍在使用的候选。
  let suffix = endpoints.length + 1;
  while (occupied.has(`/v1/endpoint-${suffix}`)) suffix++;
  return `/v1/endpoint-${suffix}`;
}
