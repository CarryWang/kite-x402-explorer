import { expect, test } from '@playwright/test';

test('diagnostic logs follow new output while preserving a scrolled-back reader', async ({ page, baseURL }) => {
  // 阻断所有实际网络诊断，日志来自本地失败或模拟证据。
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') return route.fulfill({ json: { services: [], registry: { source: 'demo' } } });
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Testnet E2E Suite', exact: true }).click();
  const run = page.getByRole('button', { name: 'Run All E2E Tests', exact: true });
  const panel = page.getByText(/Suite initialized/).locator('..');
  const runSuite = async () => {
    await run.click();
    await expect(run).toBeEnabled();
  };
  for (let index = 0; index < 4; index++) await runSuite();
  expect(await panel.evaluate(el => el.scrollHeight - el.clientHeight)).toBeGreaterThan(20);
  await expect.poll(() => panel.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(2);

  await panel.evaluate(el => {
    el.scrollTop = 0;
    el.dispatchEvent(new Event('scroll'));
  });
  await runSuite();
  expect(await panel.evaluate(el => el.scrollTop)).toBe(0);

  await panel.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    el.dispatchEvent(new Event('scroll'));
  });
  await runSuite();
  await expect.poll(() => panel.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(2);
  await expect(page.getByRole('region', { name: 'Execution logs' })).toHaveAttribute('tabindex', '0');
});
