import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('playground labels identify and focus the service, endpoint and simulation selectors', async ({ page }) => {
  await page.route('**/api/services', route => route.fulfill({
    json: { services: INITIAL_SERVICES.slice(0, 2), registry: { source: 'demo' } },
  }));
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'x402 Playground', exact: true }).click();
  const main = page.getByRole('main');
  for (const name of ['SELECT SERVICE', 'SELECT ENDPOINT', 'SIMULATE EDGE CASES']) {
    await main.getByText(name, { exact: true }).click();
    await expect(main.getByRole('combobox', { name, exact: true })).toBeFocused();
  }
  const endpoint = main.getByLabel('SELECT ENDPOINT');
  await endpoint.selectOption('GET /v1/elevation');
  await main.getByLabel('SELECT SERVICE').selectOption('kite-agent-websearch');
  await expect(endpoint).toHaveValue('POST /v1/search');
  await main.getByLabel('SIMULATE EDGE CASES').selectOption('upstream-502');
  await expect(main.getByText('Safety Invariant Test:')).toBeVisible();
});
