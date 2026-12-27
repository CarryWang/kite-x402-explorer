import { expect, test } from '@playwright/test';

test('keyboard users can retry a clipboard write without finding the builder button again', async ({ page, baseURL }) => {
  // 模拟剪贴板等待、失败和成功，不读取或写入系统剪贴板。
  await page.addInitScript(() => {
    const writes: string[] = [];
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText(text: string) {
        writes.push(text);
        window.dispatchEvent(new Event('fixture-copy-started'));
        return new Promise<void>((resolve, reject) => {
          window.addEventListener('fixture-copy-failed', () => reject(new Error('Fixture rejected copy')), { once: true });
          window.addEventListener('fixture-copy-succeeded', () => resolve(), { once: true });
        });
      },
    } });
    window.addEventListener('fixture-copy-started', () => {
      document.body.dataset.copyWrites = String(writes.length);
    });
  });
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') return route.fulfill({ json: { services: [], registry: { source: 'demo' } } });
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Manifest Builder', exact: true }).click();
  await page.getByRole('button', { name: 'Copy', exact: true }).focus();
  await page.keyboard.press('Enter');
  const pending = page.getByRole('button', { name: 'Copying…', exact: true });
  await expect(pending).toBeDisabled();
  await expect(pending).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-copy-writes', '1');

  await page.evaluate(() => window.dispatchEvent(new Event('fixture-copy-failed')));
  const failed = page.getByRole('button', { name: 'Copy failed — select text or retry', exact: true });
  await expect(failed).toBeEnabled();
  await expect(failed).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('body')).toHaveAttribute('data-copy-writes', '2');
  await page.evaluate(() => window.dispatchEvent(new Event('fixture-copy-succeeded')));
  await expect(page.getByRole('button', { name: 'Copied', exact: true })).toBeFocused();
});
