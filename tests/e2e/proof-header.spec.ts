import { expect, test } from '@playwright/test';

test('proof log actions fit on phones with and without records and restore focus', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto('/');
  const opener = page.getByRole('button', { name: /^Proofs/ });
  const drawer = page.getByRole('dialog', { name: 'Persistent Proof Logs' });
  const close = drawer.getByRole('button', { name: 'Close proof logs' });
  const upload = drawer.getByRole('button', { name: 'Import' });
  const exportAll = drawer.getByRole('button', { name: 'Export All' });
  const clear = drawer.getByTitle('Clear all stored proof records');

  for (const populated of [false, true]) {
    await opener.click();
    if (populated) {
      const address = '0x' + '11'.repeat(20);
      await drawer.locator('input[type=file]').setInputFiles({
        name: 'proof.json', mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify({
          id: 'one', timestamp: '2026-12-01T00:00:00Z', serviceName: 'weather', serviceDisplayName: 'Weather',
          endpointPath: '/v1/weather', httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD',
          tokenAddress: address, amountFormatted: '0.001 pieUSD', amountRaw: '1000000000000000',
          payerAddress: address, payToAddress: address, status: 'simulated', responseStatus: 200,
        })),
      });
      await expect(exportAll).toBeVisible();
    } else {
      await expect(exportAll).toHaveCount(0);
      await expect(clear).toHaveCount(0);
    }
    for (const width of [375, 390, 1280, 320]) {
      await page.setViewportSize({ width, height: 812 });
      for (const action of populated ? [upload, close, clear, exportAll] : [upload, close]) {
        await expect(action, 'fully visible at ' + width + 'px').toBeInViewport({ ratio: 1 });
      }
    }
    await close.click();
    await expect(drawer).toBeHidden();
    await expect(opener).toBeFocused();
  }
});
