import type { ServiceCategory, ServiceManifest, ServiceStatus } from '../types/service.js';
import { currentLatency } from './health-evidence.js';
import type { HealthStatusType, ServiceHealthStatus } from '../types/health.js';
import { usdToAtomicUnits } from './price-units.js';

// 标签覆盖清单类型的全部分类，新增合法分类时由类型检查提示同步筛选入口。
export const CATEGORY_LABELS: Record<ServiceCategory, string> = {
  ai: 'AI & ML',
  search: 'Search & Scrape',
  finance: 'DeFi & Security',
  weather: 'Weather',
  geo: 'Geography',
  data: 'Datasets',
  web: 'Web Services',
  media: 'Media',
  messaging: 'Messaging',
  shopping: 'Shopping',
  other: 'Other',
};

export type DirectorySort = 'price-asc' | 'price-desc' | 'endpoints' | 'latency-asc' | 'name';

export interface DirectoryQuery {
  network: 'all' | 'testnet' | 'mainnet';
  status: ServiceStatus | 'all';
  category: ServiceCategory | 'all';
  health: HealthStatusType | 'all';
  search: string;
  sortBy: DirectorySort;
}

export function minimumAdvertisedPrice(service: ServiceManifest): { usd: string; units: bigint } | undefined {
  let minimum: { usd: string; units: bigint } | undefined;
  for (const { price_usd: usd } of service.endpoints) {
    // 目录报价允许六位小数。用整数比较并保留原文本，排序与卡片展示同一条报价。
    const unitsText = usdToAtomicUnits(usd, 6);
    if (unitsText === null) continue;
    const units = BigInt(unitsText);
    if (!minimum || units < minimum.units) minimum = { usd, units };
  }
  return minimum;
}

function comparePrices(left: bigint | undefined, right: bigint | undefined, direction: 1 | -1): number {
  if (left === right) return 0;
  if (left === undefined) return 1;
  if (right === undefined) return -1;
  return (left < right ? -1 : 1) * direction;
}

// Failed responses follow usable samples. Other entries have no comparable latency.
function latencyRank(health: ServiceHealthStatus | undefined): [number, number] {
  const latency = currentLatency(health);
  if (latency !== null) return [0, latency];
  return [health?.status === 'down' ? 1 : 2, 0];
}

function matchesSearch(srv: ServiceManifest, search: string): boolean {
  const q = search.trim().toLowerCase();
  if (!q) return true;
  return (
    srv.name.toLowerCase().includes(q) ||
    srv.display_name.toLowerCase().includes(q) ||
    srv.description.toLowerCase().includes(q) ||
    srv.categories.some((category) =>
      category.includes(q) || CATEGORY_LABELS[category]?.toLowerCase().includes(q)) ||
    srv.endpoints.some((ep) =>
      (ep.method + ' ' + ep.path).toLowerCase().includes(q) || ep.summary.toLowerCase().includes(q)) ||
    (srv.tags?.some((t) => t.toLowerCase().includes(q)) ?? false)
  );
}

/** The directory's filters and sort order, as a pure function of its inputs. */
export function queryDirectory(
  services: readonly ServiceManifest[],
  healthMap: Record<string, ServiceHealthStatus>,
  query: DirectoryQuery,
): ServiceManifest[] {
  const filtered = services
    .filter((srv) => {
      if (query.network === 'testnet' && srv.network !== 'eip155:2368') return false;
      if (query.network === 'mainnet' && srv.network !== 'eip155:2366') return false;
      if (query.status !== 'all' && srv.status !== query.status) return false;
      if (query.category !== 'all' && !srv.categories.includes(query.category)) return false;
      if (query.health !== 'all') {
        const h = healthMap[srv.name];
        if (!h && query.health !== 'unprobed') return false;
        if (h && h.status !== query.health) return false;
      }
      return matchesSearch(srv, query.search);
    });
  const { sortBy } = query;
  if (sortBy === 'price-asc' || sortBy === 'price-desc') {
    const direction = sortBy === 'price-desc' ? -1 : 1;
    const prices = new Map(filtered.map(service => [service, minimumAdvertisedPrice(service)?.units]));
    return filtered.sort((a, b) => comparePrices(prices.get(a), prices.get(b), direction));
  }
  return filtered
    .sort((a, b) => {
      switch (sortBy) {
        case 'endpoints':
          return b.endpoints.length - a.endpoints.length;
        case 'latency-asc': {
          const [groupA, latA] = latencyRank(healthMap[a.name]);
          const [groupB, latB] = latencyRank(healthMap[b.name]);
          return groupA - groupB || latA - latB;
        }
        case 'name':
          return a.display_name.localeCompare(b.display_name);
      }
    });
}
