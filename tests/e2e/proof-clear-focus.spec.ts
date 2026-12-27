import { expect, test } from '@playwright/test';

test('clearing proof history returns focus to the next available drawer action', async ({ page, baseURL }) => {
  const proofStorageSlot = 'kite_x402_proof_records_v1';
  // 浏览器使用独立存储和一条模拟记录，取消或清除都不触及真实回执。
  await page.addInitScript(key => {
    const address = '0x' + '11'.repeat(20);
    localStorage.setItem(key, JSON.stringify([{
      id: 'focus-proof', timestamp: '2026-12-01T00:00:00Z', serviceName: 'weather', serviceDisplayName: 'Weather',
      endpointPath: '/v1/weather', httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD',
      tokenAddress: address, amountFormatted: '0.001 pieUSD', amountRaw: '1000000000000000',
      payerAddress: address, payToAddress: address, status: 'simulated', responseStatus: 200,
    }]));
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (name) {
      if (name === key && document.body.hasAttribute('data-block-proof-clear')) throw new Error('Fixture storage denial');
      return remove.call(this, name);
    };
  }, proofStorageSlot);
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') return route.fulfill({ json: { services: [], registry: { source: 'demo' } } });
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });

  await page.goto('/');
  await page.getByRole('button', { name: /^Proofs/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Persistent Proof Logs' });
  const clear = drawer.getByTitle('Clear all stored proof records');
  const upload = drawer.getByRole('button', { name: 'Import', exact: true });
  await clear.focus();

  page.once('dialog', dialog => dialog.dismiss());
  await clear.press('Enter');
  await expect(clear).toBeFocused();

  await page.evaluate(() => document.body.setAttribute('data-block-proof-clear', ''));
  page.once('dialog', dialog => dialog.accept());
  await clear.press('Enter');
  await expect(clear).toBeFocused();
  await page.evaluate(() => document.body.removeAttribute('data-block-proof-clear'));

  page.once('dialog', dialog => dialog.accept());
  await clear.press('Enter');
  await expect(clear).toHaveCount(0);
  await expect(upload).toBeFocused();
  expect(await page.evaluate(key => localStorage.getItem(key), proofStorageSlot)).toBeNull();
});
