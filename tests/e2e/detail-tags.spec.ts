import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('a tag-only directory match is visible in service details', async ({ page }) => {
  const tags = ['coastal-observations', 'w'.repeat(30)];
  const services = [
    { ...INITIAL_SERVICES[0], tags },
    { ...INITIAL_SERVICES[1], tags: undefined },
  ];
  await page.route('**/api/services', route => route.fulfill({
    json: { services, registry: { source: 'demo' } },
  }));
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  const search = page.getByRole('textbox', { name: 'Search services' });
  const details = page.getByRole('button', { name: 'Details & Spec' });
  await search.fill('COASTAL');
  await details.click();
  const dialog = page.getByRole('dialog');
  const list = dialog.getByRole('list', { name: 'Search tags' });
  await expect(list.getByRole('listitem')).toHaveText(tags);
  await page.setViewportSize({ width: 320, height: 812 });
  const card = dialog.locator('.glass-card').first();
  await expect.poll(() => card.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.keyboard.press('Escape');
  await search.fill('kite-agent-websearch');
  await details.click();
  await expect(dialog.getByRole('heading', { name: services[1].display_name })).toBeVisible();
  await expect(list).toHaveCount(0);
});
