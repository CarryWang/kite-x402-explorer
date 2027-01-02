import { test, expect } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('changing the endpoint keeps the count and updates the estimate', async ({ page }) => {
  await page.route('**/api/services', route => route.fulfill({
    json: { services: [INITIAL_SERVICES[0]], registry: { source: 'demo' } },
  }));
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Details & Spec' }).click();
  const dialog = page.getByRole('dialog');
  const calls = dialog.getByLabel('Calls', { exact: true });
  const total = dialog.locator('output[for]');
  await expect(total).toHaveText('Estimated total: $1');
  await calls.fill('123');
  await expect(total).toHaveText('Estimated total: $0.123');
  const elevation = dialog.getByRole('button', { name: /elevation/ });
  await dialog.getByRole('button', { name: /forecast/ }).focus();
  await page.keyboard.press('Tab');
  await expect(elevation).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Test in Playground' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(calls).toBeFocused();
  await expect(calls).toHaveValue('123');
  await expect(total).toHaveText('Estimated total: $0.0615');
  await page.setViewportSize({ width: 375, height: 812 });
  await calls.fill('1e3');
  await expect(calls).toHaveAttribute('aria-invalid', 'true');
  await expect(total).toContainText('whole number');
  await calls.fill('100000000');
  await expect(total).toHaveText('Estimated total: $50000');
  await expect.poll(() => total.evaluate(el => el.getBoundingClientRect().right <= innerWidth)).toBe(true);
  await calls.fill('-5');
  await expect(calls).toHaveAttribute('aria-invalid', 'true');
  await expect(total).toContainText('whole number');
});
