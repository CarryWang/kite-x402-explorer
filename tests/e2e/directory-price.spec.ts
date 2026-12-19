import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('directory cards display the same exact minimum price used for sorting', async ({ page, baseURL }) => {
  const sample = INITIAL_SERVICES[0];
  const buildService = (name: string, display_name: string, price: string) => ({
    ...sample,
    name,
    display_name,
    endpoints: [
      { ...sample.endpoints[0], path: '/v1/premium', price_usd: '10000000001' },
      { ...sample.endpoints[0], path: '/v1/basic', price_usd: price },
    ],
  });
  const services = [
    buildService('higher-quote', 'Higher quote', '10000000000.000002'),
    buildService('lower-quote', 'Lower quote', '10000000000.000001'),
    buildService('free-quote', 'Free quote', '0'),
  ];
  // 使用官方目录接口的离线替身，避免访问第三方服务或测试网。
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') {
      return route.fulfill({ json: { services, registry: { source: 'demo' } } });
    }
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });

  await page.goto('/');
  const headings = page.getByRole('heading', { level: 3, name: /^(Lower|Higher|Free) quote$/ });
  await expect(headings).toHaveText(['Free quote', 'Lower quote', 'Higher quote']);
  await expect(page.getByText('$10000000000.000001/call', { exact: true })).toBeVisible();
  await expect(page.getByText('$0/call', { exact: true })).toBeVisible();
  await page.getByLabel('Sort services').selectOption('price-desc');
  await expect(headings).toHaveText(['Higher quote', 'Lower quote', 'Free quote']);
});
