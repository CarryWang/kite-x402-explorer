import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test.use({ timezoneId: 'America/New_York' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-08T16:00:00Z'));
  await page.route('**/api/probe/**', route => route.abort());
  await page.addInitScript(() => {
    // March 8 is a 23-hour day in New York.
    const times = [
      '2026-02-06T04:59:59Z', '2026-02-07T05:00:00Z', '2026-03-02T04:59:59Z',
      '2026-03-02T05:00:00Z', '2026-03-08T04:59:59Z', '2026-03-08T05:00:00Z',
      '2026-03-09T03:59:59Z', '2026-03-09T04:00:00Z',
    ];
    localStorage.setItem('kite_x402_proof_records_v1', JSON.stringify(times.map((timestamp, i) => ({
      id: 'receipt-' + i, timestamp, network: 'eip155:2368', status: i === 6 ? 'failed' : 'simulated',
      serviceName: 'catalog-api', serviceDisplayName: 'Inventory', httpMethod: 'GET',
      tokenSymbol: 'pieUSD', tokenAddress: '0x' + '1'.repeat(40), amountRaw: '1000',
      amountFormatted: '0.001', payerAddress: '0x' + '2'.repeat(40), payToAddress: '0x' + '3'.repeat(40),
      responseStatus: i === 6 ? 500 : 200, endpointPath: '/v1/items',
    }))));
  });
  await page.goto('/');
  await page.getByRole('button', { name: /^Proofs/ }).click();
});

test('relative ranges include today and exclude future local days', async ({ page }) => {
  const drawer = page.getByRole('dialog');
  const date = drawer.getByRole('combobox', { name: 'Date' });
  const filtered = drawer.getByRole('button', { name: /Export Filtered/ });
  await date.selectOption({ label: 'Today' });
  await expect(filtered).toHaveText('Export Filtered (2)');
  await date.selectOption({ label: 'Last 7 days' });
  await expect(filtered).toHaveText('Export Filtered (4)');
  await date.selectOption({ label: 'Last 30 days' });
  await expect(filtered).toHaveText('Export Filtered (6)');
  await date.selectOption({ label: 'All dates' });
  await expect(filtered).toBeHidden();
});

test('custom local dates combine with search, status and JSON export on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const drawer = page.getByRole('dialog');
  await drawer.getByRole('combobox', { name: 'Date' }).selectOption('custom');
  const from = drawer.getByLabel('From', { exact: true });
  const to = drawer.getByLabel('To', { exact: true });
  const filtered = drawer.getByRole('button', { name: /Export Filtered/ });
  await from.fill('2026-03-08');
  await expect(filtered).toHaveText('Export Filtered (3)');
  await to.fill('2026-03-07');
  await expect(drawer.getByRole('alert')).toContainText('Start date');
  await expect(filtered).toBeDisabled();
  await to.fill('2026-03-08');
  await expect(filtered).toHaveText('Export Filtered (2)');
  await drawer.getByRole('button', { name: 'Simulated', exact: true }).click();
  const search = drawer.getByRole('textbox', { name: 'Search proof logs' });
  await search.fill('missing');
  await expect(filtered).toBeDisabled();
  await search.fill('catalog');
  await expect(filtered).toHaveText('Export Filtered (1)');
  const pending = page.waitForEvent('download');
  await filtered.click();
  const report = JSON.parse(await readFile(await (await pending).path(), 'utf8'));
  expect(report.receipts).toEqual([expect.objectContaining({ receiptId: 'receipt-5' })]);
  await from.clear();
  await expect(filtered).toHaveText('Export Filtered (6)');
});
