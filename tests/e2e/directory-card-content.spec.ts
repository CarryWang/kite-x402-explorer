import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('card actions identify their service even when display names match', async ({ page }) => {
  const services = INITIAL_SERVICES.slice(0, 2).map(service => ({ ...service, display_name: 'Shared API' }));
  await page.route('**/api/services', route => route.fulfill({
    json: { services, registry: { source: 'demo' } },
  }));
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  for (const service of services) {
    const card = page.locator('.glass-card').filter({ hasText: 'services/' + service.name });
    for (const name of ['Details & Spec', 'Playground']) {
      await expect(card.getByRole('button', { name, exact: true }))
        .toHaveAccessibleDescription('Shared API services/' + service.name);
    }
  }
});

test('long manifest text keeps directory prices inside their service card', async ({ page }) => {
  const weather = INITIAL_SERVICES[0];
  const path = '/v1/' + 'elevation'.repeat(9);
  const service = {
    ...weather,
    name: 'weather-' + 'a'.repeat(56),
    display_name: 'WeatherForecast'.repeat(5),
    description: 'Forecast data for station ' + 'b'.repeat(80),
    endpoints: [{ ...weather.endpoints[0], path }, weather.endpoints[1]],
  };
  await page.route('**/api/services', route => route.fulfill({
    json: { services: [service, INITIAL_SERVICES[1]], registry: { source: 'demo' } },
  }));
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  const card = page.locator('.glass-card').filter({ hasText: service.display_name });
  await expect(card.getByText(path, { exact: false })).toBeVisible();
  for (const width of [375, 320, 768, 1280]) {
    await page.setViewportSize({ width, height: 812 });
    const bounds = (await card.boundingBox())!;
    for (const price of [card.getByText('$0.001', { exact: true }), card.getByText(/\$0\.0005\/call/)]) {
      const box = (await price.boundingBox())!;
      expect(box.x + box.width, `price at ${width}px`).toBeLessThanOrEqual(bounds.x + bounds.width);
    }
    expect(await card.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  }
});
