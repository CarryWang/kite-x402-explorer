import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('detail buttons expose the selected method when endpoints share a path', async ({ page }) => {
  const service = INITIAL_SERVICES[0];
  const get = service.endpoints[0];
  const post = { ...get, method: 'POST', summary: 'Submit a forecast request' };
  await page.route('**/api/services', route => route.fulfill({
    json: { services: [{ ...service, endpoints: [get, post] }], registry: { source: 'demo' } },
  }));
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Details & Spec' }).click();
  const dialog = page.getByRole('dialog');
  const first = dialog.getByRole('button', { name: /GET.*forecast/ });
  const second = dialog.getByRole('button', { name: /POST.*forecast/ });
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(second).toHaveAttribute('aria-pressed', 'false');
  await first.focus();
  await page.keyboard.press('Tab');
  await expect(second).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog.getByText(post.summary, { exact: true })).toBeVisible();
  await expect(second).toHaveAttribute('aria-pressed', 'true');
  await expect(first).toHaveAttribute('aria-pressed', 'false');
  await first.click();
  await expect(first).toHaveAttribute('aria-pressed', 'true');
  await expect(second).toHaveAttribute('aria-pressed', 'false');
});
