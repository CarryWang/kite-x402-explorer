import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

async function openProofs(page: Page, failed = false) {
  await page.addInitScript((failed) => {
    const common = {
      timestamp: '2026-12-01T00:00:00Z', network: 'eip155:2368', status: 'simulated',
      tokenSymbol: 'pieUSD', tokenAddress: '0x' + '1'.repeat(40), amountRaw: '1000',
      amountFormatted: '0.001', payerAddress: '0x' + '2'.repeat(40), payToAddress: '0x' + '3'.repeat(40),
      responseStatus: 200, endpointPath: '/v1/items',
    };
    localStorage.setItem('kite_x402_proof_records_v1', JSON.stringify([
      { ...common, id: 'a', serviceName: 'catalog-api', serviceDisplayName: 'Inventory', httpMethod: 'GET' },
      { ...common, id: 'prf_Stock_42', payToAddress: '0x' + 'ab'.repeat(20), ...(failed ? { status: 'failed', responseStatus: 500 } : {}), serviceName: 'stock-api', serviceDisplayName: 'Warehouse', httpMethod: 'POST' },
      { ...common, id: 'c', serviceName: 'catalog-api', serviceDisplayName: 'Archived', httpMethod: 'GET',
        status: 'aborted_502', responseStatus: 502 },
    ]));
  }, failed);
  await page.goto('/');
  await page.getByRole('button', { name: /^Proofs/ }).click();
}

test('proof search finds receipt service names and distinguishes methods on the same path', async ({ page }) => {
  await openProofs(page, true);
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

  const failed = drawer.getByRole('button', { name: 'Failed', exact: true });
  await failed.click();
  await expect(failed).toHaveAttribute('aria-pressed', 'true');
  await expect(inventory).toBeHidden();
  await expect(warehouse).toBeVisible();
  await search.fill('catalog-api');
  await expect(drawer.getByText('No proofs match these filters')).toBeVisible();
  await drawer.getByRole('button', { name: 'All', exact: true }).click();
  await expect(inventory).toBeVisible();
  await expect(warehouse).toBeHidden();
});

test('filtered exports follow search and status while Export All keeps every receipt', async ({ page }) => {
  await openProofs(page);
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
  await search.fill('  0xABabAB  ');
  await checkDownload('Export Filtered (1)', ['prf_Stock_42']);
  await search.fill('prf_stock');
  await expect(filtered).toBeDisabled();
  await search.fill('  PRF_stock_42  ');
  await checkDownload('Export Filtered (1)', ['prf_Stock_42']);
  await drawer.getByRole('button', { name: '502 Guarded', exact: true }).click();
  await expect(filtered).toBeDisabled();
  await drawer.getByRole('button', { name: 'All', exact: true }).click();
  await search.fill(' CATALOG-api ');
  await checkDownload('Export Filtered (2)', ['a', 'c']);
  await drawer.getByRole('button', { name: 'Simulated', exact: true }).click();
  await checkDownload('Export Filtered (1)', ['a']);
  await search.fill('no matches');
  await expect(filtered).toBeDisabled();
  await checkDownload('Export All', ['a', 'prf_Stock_42', 'c']);
  await search.clear();
  await checkDownload('Export Filtered (2)', ['a', 'prf_Stock_42']);
  await drawer.getByRole('button', { name: 'All', exact: true }).click();
  await expect(filtered).toBeHidden();
});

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

test('resetting unmatched proof filters restores all receipts and focuses search', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await openProofs(page, true);
  const drawer = page.getByRole('dialog');
  const search = drawer.getByRole('textbox', { name: 'Search proof logs' });
  const stored = () => page.evaluate(() => localStorage.getItem('kite_x402_proof_records_v1'));
  const before = await stored();
  await search.fill('catalog-api');
  await drawer.getByRole('button', { name: 'Failed', exact: true }).click();
  await expect(drawer.getByText(/Run an interactive request/)).toBeHidden();
  const reset = drawer.getByRole('button', { name: 'Reset proof filters' });
  await reset.press('Enter');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(drawer.getByRole('button', { name: 'All', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(reset).toBeHidden();
  for (const name of ['Inventory', 'Warehouse', 'Archived']) {
    await expect(drawer.getByText(name, { exact: true })).toBeVisible();
  }
  expect(await stored()).toBe(before);
});

test('an empty log offers setup guidance even when a search term is present', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: /^Proofs/ }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByRole('textbox', { name: 'Search proof logs' }).fill('catalog');
  await expect(drawer.getByText(/Run an interactive request/)).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Reset proof filters' })).toHaveCount(0);
});
