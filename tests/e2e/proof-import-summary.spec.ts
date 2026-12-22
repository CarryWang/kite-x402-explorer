import { expect, test } from '@playwright/test';

test('proof import distinguishes invalid entries, duplicate IDs and older records', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: /^Proofs/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Persistent Proof Logs' });
  const upload = (data: unknown) => drawer.locator('input[type="file"]').setInputFiles({
    name: 'batch.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  });
  const address = '0x' + '11'.repeat(20);
  const proof = {
    id: 'weather-1', timestamp: '2026-12-01T00:00:00Z', serviceName: 'weather', serviceDisplayName: 'Weather',
    endpointPath: '/v1/weather', httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD',
    tokenAddress: address, amountFormatted: '0.001 pieUSD', amountRaw: '1000000000000000',
    payerAddress: address, payToAddress: address, status: 'simulated', responseStatus: 200,
  };
  const status = drawer.getByText(/Imported [0-9]+ new proof record/);
  await upload({ receipts: [proof, null, proof, { ...proof, id: 'invalid', amountRaw: 'abc' }] });
  await expect(status).toContainText('Imported 1 new proof record');
  await expect(status).toContainText('2 invalid');
  await expect(status).toContainText('1 duplicate');
  await expect(status).not.toContainText('older');
  const storedIds = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('kite_x402_proof_records_v1')!).map((row: { id: string }) => row.id));
  expect(await storedIds()).toEqual([proof.id]);

  const batch = Array.from({ length: 99 }, (_, i) => ({ ...proof, id: 'batch-' + i }));
  const older = { ...proof, id: 'older', timestamp: '2026-11-30T00:00:00Z' };
  await upload([proof, older, ...batch, null]);
  await expect(status).toContainText('Imported 99 new proof record');
  await expect(status).toContainText('1 invalid');
  await expect(status).toContainText('1 duplicate');
  await expect(status).toContainText('1 older');
  expect(await storedIds()).toEqual([proof.id, ...batch.map(row => row.id)]);

  await upload(proof);
  await expect(drawer.getByRole('status')).toHaveText('Imported 0 new proof records. 1 duplicate ID skipped.');
  const failure = page.waitForEvent('dialog').then(async dialog => {
    await dialog.accept();
    return dialog.message();
  });
  await upload([null]);
  expect(await failure).toContain('No valid x402 payment proof records');
  await expect(status).toHaveCount(0);

  // A blocked write is a storage failure, even when the log is full.
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'kite_x402_proof_records_v1') throw new DOMException('Blocked', 'QuotaExceededError');
      write.call(this, key, value);
    };
  });
  const blocked = page.waitForEvent('dialog').then(async dialog => {
    await dialog.accept();
    return dialog.message();
  });
  await upload({ ...proof, id: 'new', timestamp: '2026-12-02T00:00:00Z' });
  expect(await blocked).toContain('Failed to persist imported proofs');
  await expect(status).toHaveCount(0);
  expect(await storedIds()).not.toContain('new');
});
