import { expect, test } from '@playwright/test';

test('builder prevents invalid manifests from entering the local directory and simulator', async ({ page, baseURL }) => {
  // 本回归只验证浏览器中的编辑和导航，不访问服务端代理或外部网络。
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') {
      return route.fulfill({ json: { services: [], registry: { source: 'demo' } } });
    }
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Manifest Builder' }).click();
  const slug = page.getByRole('textbox', { name: /service slug/i });
  const simulate = page.getByRole('button', { name: 'Simulate in Playground' });
  const originalSlug = await slug.inputValue();
  await expect(simulate).toBeEnabled();

  await slug.fill('');
  await expect(page.getByText('Validation Discrepancies', { exact: true })).toBeVisible();
  await expect(simulate).toBeDisabled();
  await expect(page.getByRole('heading', { name: 'Service Manifest Visual Builder' })).toBeVisible();

  await slug.fill(originalSlug);
  await expect(simulate).toBeEnabled();
  await simulate.click();
  await expect(page.getByRole('heading', { name: /x402 Protocol Playground/ })).toBeVisible();

  await page.getByRole('button', { name: 'Manifest Builder' }).click();
  await page.getByRole('button', { name: 'Blank', exact: true }).click();
  await expect(simulate).toBeEnabled();
  await simulate.click();
  await expect(page.getByRole('heading', { name: /x402 Protocol Playground/ })).toBeVisible();
});
