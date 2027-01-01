import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('directory Playground actions are available only for the bundled demo source', async ({ page, baseURL }) => {
  let source: 'official' | 'demo' = 'official';
  // 只验证目录来源和组件导航，所有外部服务与探测接口都由测试隔离。
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') {
      return route.fulfill({ json: {
        services: [INITIAL_SERVICES[0]],
        registry: { source, commit: 'a'.repeat(40), fetchedAt: '2026-12-22T00:00:00Z', stale: false, errors: [] },
      } });
    }
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });
  await page.goto('/');
  const cardAction = page.getByRole('button', { name: 'Playground', exact: true });
  const details = page.getByRole('button', { name: 'Details & Spec', exact: true });
  await expect.soft(cardAction).toBeDisabled();
  await details.click();
  const detailAction = page.getByRole('dialog').getByRole('button', { name: 'Test in Playground', exact: true });
  await expect.soft(detailAction).toBeDisabled();

  source = 'demo';
  await page.reload();
  await expect(cardAction).toBeEnabled();
  await details.click();
  await expect(detailAction).toBeEnabled();
  await detailAction.click();
  await expect(page.getByRole('heading', { name: /x402 Protocol Playground/ })).toBeVisible();
});
