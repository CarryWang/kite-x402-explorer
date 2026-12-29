import { expect, test } from '@playwright/test';

test('adding an endpoint takes keyboard users directly to its path', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Manifest Builder' }).click();
  const add = page.getByRole('button', { name: 'Add Endpoint' });
  const paths = page.getByLabel('Endpoint path');
  const first = await paths.first().inputValue();
  await add.press('Enter');
  await expect(paths).toHaveCount(2);
  await expect(paths.last()).toBeFocused();
  await page.keyboard.type('/v1/items');
  await expect(paths.last()).toHaveValue('/v1/items');
  await expect(paths.first()).toHaveValue(first);
  await add.press('Space');
  await expect(paths).toHaveCount(3);
  await expect(paths.last()).toBeFocused();
  await expect(paths.nth(1)).toHaveValue('/v1/items');
});
