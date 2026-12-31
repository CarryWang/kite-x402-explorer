import { expect, test } from '@playwright/test';

test('snippet copy retains focus and ignores repeated activation during a write', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: () => new Promise<void>(resolve => {
        const root = document.documentElement;
        root.dataset.writes = String(Number(root.dataset.writes ?? 0) + 1);
        window.addEventListener('finish-copy', () => resolve(), { once: true });
      }),
    } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Details & Spec' }).first().click();
  const copy = page.getByTitle('Copy snippet');
  await copy.press('Enter');
  await expect(copy).toContainText('Copying');
  // Natively disabled while pending (not just aria-disabled), so neither
  // keyboard nor pointer activation can start a second clipboard write.
  await expect(copy).toBeDisabled();
  await expect(copy).not.toHaveAttribute('aria-disabled', 'true');
  await copy.click({ force: true });
  await page.keyboard.press('Space');
  await expect(page.locator('html')).toHaveAttribute('data-writes', '1');
  await page.evaluate(() => window.dispatchEvent(new Event('finish-copy')));
  await expect(copy).toContainText('Copied');
  await expect(copy).toBeEnabled();
  await expect(copy).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-writes', '2');
  await page.evaluate(() => window.dispatchEvent(new Event('finish-copy')));
  await expect(copy).toContainText('Copied');
});
