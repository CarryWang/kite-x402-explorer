import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('service detail prices and actions fit without horizontal scrolling', async ({ page }) => {
  const weather = INITIAL_SERVICES[0];
  const longPath = '/v1/' + 'elevation'.repeat(9);
  const service = { ...weather, endpoints: [weather.endpoints[0], { ...weather.endpoints[1], path: longPath }] };
  await page.route('**/api/services', route => route.fulfill({
    json: { services: [service], registry: { source: 'demo' } },
  }));
  await page.route('**/api/probe/**', route => route.abort());
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Details & Spec' }).click();
  const dialog = page.getByRole('dialog');
  const card = dialog.locator('.glass-card').first();
  const action = dialog.getByRole('button', { name: 'Test in Playground' });
  for (const width of [1280, 768, 390, 375, 320]) {
    await page.setViewportSize({ width, height: 812 });
    for (const [path, price] of [[/forecast/, '$0.001'], [/elevation/, '$0.0005']] as const) {
      await dialog.getByRole('button', { name: path }).click();
      await expect.poll(() => card.evaluate(el => el.scrollWidth - el.clientWidth),
        { message: `detail overflow at ${width}px for ${path}` }).toBe(0);
      const bounds = await card.boundingBox();
      for (const control of [action, dialog.getByText(price, { exact: true })]) {
        await expect(control).toBeVisible();
        const box = await control.boundingBox();
        expect(box!.x).toBeGreaterThanOrEqual(bounds!.x);
        expect(box!.x + box!.width).toBeLessThanOrEqual(bounds!.x + bounds!.width);
      }
    }
  }
  await action.click();
  await expect(dialog).toBeHidden();
});
