import { expect, test } from '@playwright/test';

test('clearing directory search keeps keyboard focus and category filters', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  const search = page.getByRole('textbox', { name: 'Search services' });
  const weather = page.getByRole('group', { name: 'Category filters' })
    .getByRole('button', { name: 'Weather' });
  await weather.click();
  await search.fill('forecast');
  await search.press('Tab');
  const clear = page.getByRole('button', { name: 'Clear', exact: true });
  await expect(clear).toBeFocused();
  await clear.press('Enter');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await page.keyboard.type('rain');
  await expect(search).toHaveValue('rain');
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(weather).toHaveAttribute('aria-pressed', 'true');
});
