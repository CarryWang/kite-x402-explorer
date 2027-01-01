import type { ServiceCategory, ServiceManifest, ServiceStatus } from '../types/service.js';
import { currentLatency } from './health-evidence.js';
import type { HealthStatusType, ServiceHealthStatus } from '../types/health.js';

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

export const DEFAULT_DIRECTORY_QUERY: DirectoryQuery = {
  network: 'all', status: 'all', category: 'all', health: 'all', search: '', sortBy: 'price-asc',
};

// Only a finite, non-negative price is comparable; a service with no usable
// price sorts after priced services in both directions instead of first
// (price-desc) or in NaN order (an unparseable price_usd).
const minPrice = (srv: ServiceManifest): number | null => {
  let min: number | null = null;
  for (const ep of srv.endpoints) {
    const text = typeof ep.price_usd === 'string' ? ep.price_usd.trim() : '';
    const price = text === '' ? NaN : Number(text);
    if (Number.isFinite(price) && price >= 0 && (min === null || price < min)) min = price;
  }
  return min;
};

function comparePrice(a: ServiceManifest, b: ServiceManifest, direction: 1 | -1): number {
  const priceA = minPrice(a);
  const priceB = minPrice(b);
  if (priceA === null || priceB === null) {
    return priceA === priceB ? 0 : priceA === null ? 1 : -1;
  }
  return direction * (priceA - priceB);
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
    q === 'services/' + srv.name.toLowerCase() ||
    srv.name.toLowerCase().includes(q) ||
    srv.display_name.toLowerCase().includes(q) ||
    srv.description.toLowerCase().includes(q) ||
    srv.categories.some((category) =>
      q === '#' + category || category.includes(q) || CATEGORY_LABELS[category]?.toLowerCase().includes(q)) ||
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
  const ownHealth = (name: string): ServiceHealthStatus | undefined =>
    Object.hasOwn(healthMap, name) ? healthMap[name] : undefined;

  return services
    .filter((srv) => {
      if (query.network === 'testnet' && srv.network !== 'eip155:2368') return false;
      if (query.network === 'mainnet' && srv.network !== 'eip155:2366') return false;
      if (query.status !== 'all' && srv.status !== query.status) return false;
      if (query.category !== 'all' && !srv.categories.includes(query.category)) return false;
      if (query.health !== 'all') {
        const h = ownHealth(srv.name);
        if (!h && query.health !== 'unprobed') return false;
        if (h && h.status !== query.health) return false;
      }
      return matchesSearch(srv, query.search);
    })
    .sort((a, b) => {
      switch (query.sortBy) {
        case 'price-asc':
          return comparePrice(a, b, 1);
        case 'price-desc':
          return comparePrice(a, b, -1);
        case 'endpoints':
          return b.endpoints.length - a.endpoints.length;
        case 'latency-asc': {
          const [groupA, latA] = latencyRank(ownHealth(a.name));
          const [groupB, latB] = latencyRank(ownHealth(b.name));
          return groupA - groupB || latA - latB;
        }
        case 'name':
          return a.display_name.localeCompare(b.display_name);
      }
    });
}
