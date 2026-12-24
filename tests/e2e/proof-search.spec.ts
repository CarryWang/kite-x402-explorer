import { expect, test } from '@playwright/test';

test('clearing proof search returns focus for the next query', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /^Proofs/ }).click();
  const drawer = page.getByRole('dialog');
  const search = drawer.getByRole('textbox', { name: 'Search proof logs' });
  await search.fill('catalog');
  await search.press('Tab');
  await page.keyboard.press('Enter');
  await expect(search).toHaveValue('');
  await expect(search).toBeFocused();
  await page.keyboard.type('stock');
  await expect(search).toHaveValue('stock');
  await expect(drawer.getByRole('button', { name: 'Clear proof search' })).toBeVisible();
});

test('proof search finds receipt service names and distinguishes methods on the same path', async ({ page }) => {
  await page.addInitScript(() => {
    const common = {
      timestamp: '2026-12-01T00:00:00Z', network: 'eip155:2368', status: 'simulated',
      tokenSymbol: 'pieUSD', tokenAddress: '0x' + '1'.repeat(40), amountRaw: '1000',
      amountFormatted: '0.001', payerAddress: '0x' + '2'.repeat(40), payToAddress: '0x' + '3'.repeat(40),
      responseStatus: 200, endpointPath: '/v1/items',
    };
    localStorage.setItem('kite_x402_proof_records_v1', JSON.stringify([
      { ...common, id: 'a', serviceName: 'catalog-api', serviceDisplayName: 'Inventory', httpMethod: 'GET' },
      { ...common, id: 'b', serviceName: 'stock-api', serviceDisplayName: 'Warehouse', httpMethod: 'POST' },
    ]));
  });
  await page.goto('/');
  await page.getByRole('button', { name: /^Proofs/ }).click();
  const drawer = page.getByRole('dialog');
  const search = drawer.getByPlaceholder(/Search by service/);
  const inventory = drawer.getByText('Inventory', { exact: true });
  const warehouse = drawer.getByText('Warehouse', { exact: true });
  await expect(inventory).toBeVisible();
  await expect(warehouse).toBeVisible();
  await search.fill('  CATALOG-api  ');
  await expect(inventory).toBeVisible();
  await expect(warehouse).toBeHidden();
  await search.fill('post /v1/items');
  await expect(inventory).toBeHidden();
  await expect(warehouse).toBeVisible();
  await search.fill('/v1/items');
  await expect(inventory).toBeVisible();
  await expect(warehouse).toBeVisible();
});
