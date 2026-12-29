import { expect, test } from '@playwright/test';

test('blocked proof deletion and clearing show alerts until a successful retry', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  await page.evaluate(() => {
    const key = 'kite_x402_proof_records_v1';
    const address = '0x' + '11'.repeat(20);
    localStorage.setItem(key, JSON.stringify(['Weather', 'News'].map(name => ({
      id: name, timestamp: '2026-12-01T00:00:00Z', serviceName: name, serviceDisplayName: name,
      endpointPath: '/v1/data', httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD',
      tokenAddress: address, amountFormatted: '1 pieUSD', amountRaw: '1000',
      payerAddress: address, payToAddress: address, status: 'simulated', responseStatus: 200,
    }))));
    for (const method of ['setItem', 'removeItem'] as const) {
      const original = Storage.prototype[method];
      Object.defineProperty(Storage.prototype, method, {
        configurable: true,
        value(this: Storage, slot: string, ...args: string[]) {
          if (slot !== key) return Reflect.apply(original, this, [slot, ...args]);
          Object.defineProperty(Storage.prototype, method, { value: original });
          throw new DOMException('Blocked', 'SecurityError');
        },
      });
    }
    window.dispatchEvent(new StorageEvent('storage', { key, storageArea: localStorage }));
  });
  await page.getByRole('button', { name: /^Proofs/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Persistent Proof Logs' });
  const alert = drawer.getByRole('alert');
  const weather = drawer.getByText('Weather', { exact: true });
  const news = drawer.getByText('News', { exact: true });
  await weather.click();
  const remove = drawer.getByRole('button', { name: 'Delete', exact: true });
  await remove.click();
  await expect(alert).toContainText('Could not delete this proof');
  await expect(weather).toBeVisible();
  await remove.click();
  await expect(alert).toHaveCount(0);
  await expect(weather).toHaveCount(0);

  const clear = drawer.getByTitle('Clear all stored proof records');
  page.on('dialog', dialog => dialog.accept());
  await clear.click();
  await expect(alert).toContainText('Could not clear proof history');
  await expect(news).toBeVisible();
  await clear.click();
  await expect(alert).toHaveCount(0);
  await expect(drawer.getByText('No Payment Proofs Found')).toBeVisible();
});
