import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('directory exposes the updated result count without moving search focus', async ({ page, baseURL }) => {
  const services = [
    { ...INITIAL_SERVICES[0], name: 'alpha-sample', display_name: 'Alpha sample' },
    { ...INITIAL_SERVICES[0], name: 'beta-sample', display_name: 'Beta sample' },
  ];
  // 只使用本地目录替身，回归不调用服务或真实探测接口。
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') return route.fulfill({ json: { services, registry: { source: 'demo' } } });
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });
  await page.goto('/');
  const search = page.getByLabel('Search services', { exact: true });
  const resultCount = page.getByRole('status').filter({ hasText: /Found/ });
  await expect(resultCount).toHaveText('Found 2 services');
  await expect(resultCount).toHaveAttribute('aria-atomic', 'true');
  await search.fill('alpha-sample');
  await expect(resultCount).toHaveText('Found 1 service');
  await search.fill('does-not-exist');
  await expect(resultCount).toHaveText('Found 0 services');
  await expect(search).toBeFocused();
  await search.fill('');
  await expect(resultCount).toHaveText('Found 2 services');
});
