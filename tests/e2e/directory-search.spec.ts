import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('clearing directory search keeps keyboard focus and category filters', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  const search = page.getByRole('textbox', { name: 'Search services' });
  const weather = page.getByRole('group', { name: 'Category filters' })
    .getByRole('button', { name: 'Weather' });
  await expect(page.getByRole('button', { name: 'Clear', exact: true })).toBeHidden();
  await weather.click();
  await search.fill('forecast');
  await search.press('Tab');
  const clear = page.getByRole('button', { name: 'Clear', exact: true });
  await expect(clear).toBeVisible();
  await expect(clear).toBeFocused();
  await clear.press('Enter');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(clear).toBeHidden();
  await page.keyboard.type('rain');
  await expect(search).toHaveValue('rain');
  await expect(clear).toBeVisible();
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await expect(weather).toHaveAttribute('aria-pressed', 'true');
});

test('returning from the playground keeps the directory query until reset or reload', async ({ page }) => {
  await page.route('**/api/services', route => route.fulfill({
    json: { services: INITIAL_SERVICES.slice(0, 2), registry: { source: 'demo' } },
  }));
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  const search = page.getByRole('textbox', { name: 'Search services' });
  const sort = page.getByLabel('Sort services');
  const option = (group: string, name: string) =>
    page.getByRole('group', { name: group }).getByRole('button', { name, exact: true });
  const choices = [
    option('Network filter', 'Testnet (pieUSD)'),
    option('Category filters', 'Weather'),
    option('Service status filters', 'testnet'),
    option('Health filters', 'Probe unavailable'),
  ];
  for (const choice of choices) await choice.click();
  await search.fill('  FORECAST  ');
  await sort.selectOption('name');
  const cards = page.getByRole('button', { name: 'Details & Spec' });
  await expect(cards).toHaveCount(1);
  await page.getByRole('button', { name: 'Playground', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Reset Flow' })).toBeVisible();
  await page.getByRole('button', { name: 'Services Directory', exact: true }).click();
  await expect(search).toHaveValue('  FORECAST  ');
  await expect(sort).toHaveValue('name');
  for (const choice of choices) await expect(choice).toHaveAttribute('aria-pressed', 'true');
  await expect(cards).toHaveCount(1);

  await page.getByRole('button', { name: 'Reset all filters' }).click();
  await page.getByRole('button', { name: 'Architecture & Docs' }).click();
  await page.getByRole('button', { name: 'Back to Services Directory' }).click();
  await expect(search).toHaveValue('');
  await expect(sort).toHaveValue('name');
  await expect(page.getByRole('button', { name: 'Reset all filters' })).toHaveCount(0);
  await expect(cards).toHaveCount(2);
  await search.fill('forecast');
  await page.reload();
  await expect(search).toHaveValue('');
  await expect(sort).toHaveValue('price-asc');
});
