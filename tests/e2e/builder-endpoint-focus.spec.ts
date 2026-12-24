import { expect, test } from '@playwright/test';

test('keyboard endpoint removal keeps focus on the next available builder control', async ({ page, baseURL }) => {
  // 仅驱动浏览器端编辑器及焦点，不调用任何真实目录或钱包服务。
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') return route.fulfill({ json: { services: [], registry: { source: 'demo' } } });
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Manifest Builder', exact: true }).click();
  await page.getByRole('button', { name: 'Blank', exact: true }).click();
  const add = page.getByRole('button', { name: 'Add Endpoint', exact: true });
  const remove = (index: number) => page.getByRole('button', { name: `Remove endpoint ${index}`, exact: true });
  for (let index=0;index<3;index++) await add.click();
  await remove(4).press('Enter');
  await expect(remove(4)).toHaveCount(0);
  await expect(remove(3)).toBeFocused();
  await remove(2).press('Enter');
  await expect(remove(3)).toHaveCount(0);
  await expect(remove(2)).toBeFocused();
  await remove(2).press('Enter');
  await expect(remove(2)).toHaveCount(0);
  await expect(add).toBeFocused();
});
