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

  const newer = { ...proof, id: 'newer', timestamp: '2026-12-02T00:00:00Z' };
  const before = await storedIds();
  const cancel = page.waitForEvent('dialog').then(async dialog => {
    await dialog.dismiss();
    return dialog.message();
  });
  await upload([newer, newer, older]);
  expect(await cancel).toContain('remove 1 existing local proof record.');
  await expect(drawer.getByRole('status')).toHaveText('Import cancelled.');
  expect(await storedIds()).toEqual(before);

  page.once('dialog', dialog => dialog.accept());
  await upload([newer, newer, older]);
  await expect(status).toContainText('Imported 1 new proof record.');
  expect(await storedIds()).toEqual([newer.id, ...before.slice(0, -1)]);

  // A blocked write is a storage failure, even when the log is full.
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'kite_x402_proof_records_v1') throw new DOMException('Blocked', 'QuotaExceededError');
      write.call(this, key, value);
    };
  });
  page.once('dialog', dialog => dialog.accept());
  const blocked = page.waitForEvent('dialog', dialog => dialog.type() === 'alert').then(async dialog => {
    await dialog.accept();
    return dialog.message();
  });
  await upload({ ...proof, id: 'new', timestamp: '2026-12-02T00:00:00Z' });
  expect(await blocked).toContain('Failed to persist imported proofs');
  await expect(status).toHaveCount(0);
  expect(await storedIds()).not.toContain('new');
});

test('an unreadable receipt file can be retried without disturbing saved proofs', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: /^Proofs/ }).click();
  const drawer = page.getByRole('dialog');
  const input = drawer.locator('input[type=file]');
  const address = '0x' + '11'.repeat(20);
  const upload = (id: string) => input.setInputFiles({
    name: 'proof.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({
      id, timestamp: '2026-12-01T00:00:00Z', serviceName: 'weather', serviceDisplayName: 'Weather',
      endpointPath: '/v1/weather', httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD',
      tokenAddress: address, amountFormatted: '0.001 pieUSD', amountRaw: '1000000000000000',
      payerAddress: address, payToAddress: address, status: 'simulated', responseStatus: 200,
    })),
  });
  await upload('first');
  await expect(drawer.getByRole('status')).toContainText('Imported 1');
  const ids = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('kite_x402_proof_records_v1')!).map((row: { id: string }) => row.id));

  // Fail just the next file read. The retry uses the browser's real reader.
  await page.evaluate(() => {
    const read = FileReader.prototype.readAsText;
    FileReader.prototype.readAsText = function () {
      FileReader.prototype.readAsText = read;
      queueMicrotask(() => this.dispatchEvent(new ProgressEvent('error')));
    };
  });
  await upload('second');
  await expect(drawer.getByRole('alert')).toContainText(/read.*file/i);
  await expect(drawer.getByRole('status')).toHaveCount(0);
  await expect(input).toHaveValue('');
  expect(await ids()).toEqual(['first']);

  await upload('second');
  await expect(drawer.getByRole('status')).toContainText('Imported 1');
  await expect(drawer.getByRole('alert')).toHaveCount(0);
  expect(await ids()).toEqual(['first', 'second']);
});
