import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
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
      { ...common, id: 'c', serviceName: 'catalog-api', serviceDisplayName: 'Archived', httpMethod: 'GET',
        status: 'aborted_502', responseStatus: 502 },
    ]));
  });
  await page.goto('/');
  await page.getByRole('button', { name: /^Proofs/ }).click();
});

test('proof search finds receipt service names and distinguishes methods on the same path', async ({ page }) => {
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

test('filtered exports follow search and status while Export All keeps every receipt', async ({ page }) => {
  const drawer = page.getByRole('dialog');
  const search = drawer.getByPlaceholder(/Search by service/);
  const filtered = drawer.getByRole('button', { name: /Export Filtered/ });
  const checkDownload = async (name: string, ids: string[]) => {
    const pending = page.waitForEvent('download');
    await drawer.getByRole('button', { name, exact: true }).click();
    const download = await pending;
    const report = JSON.parse(await readFile(await download.path(), 'utf8'));
    expect(report.count).toBe(ids.length);
    expect(report.receipts.map((receipt: { receiptId: string }) => receipt.receiptId)).toEqual(ids);
  };

  await search.fill('   ');
  await expect(filtered).toBeHidden();
  await search.fill(' CATALOG-api ');
  await checkDownload('Export Filtered (2)', ['a', 'c']);
  await drawer.getByRole('button', { name: 'Simulated', exact: true }).click();
  await checkDownload('Export Filtered (1)', ['a']);
  await search.fill('no matches');
  await expect(filtered).toBeDisabled();
  await checkDownload('Export All', ['a', 'b', 'c']);
  await search.clear();
  await checkDownload('Export Filtered (2)', ['a', 'b']);
  await drawer.getByRole('button', { name: 'All', exact: true }).click();
  await expect(filtered).toBeHidden();
});
