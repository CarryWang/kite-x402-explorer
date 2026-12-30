import { test, expect } from '@playwright/test';
import { KITE_MAINNET } from '../../src/types/kite.js';

test('payment statistics follow date, search and status without changing history', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route('**/api/probe/**', route => route.abort());
  await page.addInitScript(address => {
    const base = {
      timestamp: '2026-12-01T12:00:00Z', network: 'mainnet', serviceName: 'catalog',
      serviceDisplayName: 'Catalog', httpMethod: 'GET', endpointPath: '/items', responseStatus: 200,
      tokenSymbol: 'USDC.e', tokenAddress: address, amountRaw: '1500000', amountFormatted: '1.5',
      payerAddress: address, payToAddress: address,
    };
    localStorage.setItem('kite_x402_proof_records_v1', JSON.stringify([
      { ...base, id: 'a', status: 'settled', txHash: '0x' + '12'.repeat(32) },
      { ...base, id: 'b', status: 'failed', responseStatus: 500, endpointPath: '/stock' },
      { ...base, id: 'c', status: 'simulated', timestamp: '2026-11-20T12:00:00Z' },
    ]));
  }, KITE_MAINNET.assetAddress);
  await page.goto('/');
  await page.getByRole('button', { name: /^Proofs/ }).click();
  const drawer = page.getByRole('dialog');
  const stats = drawer.getByRole('region', { name: 'Payment statistics' });
  const stored = () => page.evaluate(() => localStorage.getItem('kite_x402_proof_records_v1'));
  const before = await stored();
  await expect(stats).toContainText('3 matching receipts');
  await expect(stats).toContainText('Reported settlement rate 50.0% (1/2)');
  await expect(stats).toContainText('Simulation success rate 100.0% (1/1)');
  await drawer.getByRole('combobox', { name: 'Date' }).selectOption('custom');
  await drawer.getByLabel('From', { exact: true }).fill('2026-11-29');
  await expect(stats).not.toContainText('Simulation success rate');
  await expect(stats).toContainText('1.5 USDC.e · mainnet');
  await drawer.getByRole('button', { name: 'Failed', exact: true }).click();
  await expect(stats).toContainText('0.0% (0/1)');
  await expect(stats).not.toContainText('USDC.e');
  await drawer.getByRole('textbox', { name: 'Search proof logs' }).fill('/items');
  await expect(stats).toHaveText('Payment statistics · 0 matching receipts');
  expect(await stored()).toBe(before);
});
