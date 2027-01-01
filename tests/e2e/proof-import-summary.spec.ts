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
  await upload([null]);
  await expect(drawer.getByRole('alert')).toContainText('Entry 1. Expected a receipt object');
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
  await upload({ ...proof, id: 'new', timestamp: '2026-12-02T00:00:00Z' });
  await expect(drawer.getByRole('alert')).toContainText('Failed to persist imported proofs');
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

test('a mixed receipt import preserves provenance and drops contradictory settlements', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: /^Proofs/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Persistent Proof Logs' });
  const address = '0x' + '11'.repeat(20);
  const failed = {
    timestamp: '2026-12-30T00:00:00Z', serviceName: 'weather', serviceDisplayName: 'Weather',
    endpointPath: '/weather', httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD',
    tokenAddress: address, amountFormatted: '1 pieUSD', amountRaw: '1000000000000000000',
    payerAddress: address, payToAddress: address, status: 'failed', responseStatus: 500,
  };
  const receipts = [
    { ...failed, id: 'legacy' },
    { ...failed, id: 'demo', source: 'simulation' },
    { ...failed, id: 'report', source: 'reported' },
    { ...failed, id: 'conflict', settled: true },
  ];
  await drawer.locator('input[type="file"]').setInputFiles({
    name: 'sources.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ receipts })),
  });
  await expect(drawer.getByRole('status')).toContainText('Imported 3 new proof records');
  await expect(drawer.getByRole('status')).toContainText('1 invalid');
  await expect(drawer.getByRole('status')).toContainText('Entry 4. Inconsistent settlement evidence');
  const buttons = drawer.getByRole('button', { name: 'Details for Weather' });
  for (const [index, message] of ['Unverified source.', 'Simulation.', 'Reported by the receipt.'].entries()) {
    await buttons.nth(index).press('Enter');
    await expect(drawer.getByText(message, { exact: true })).toBeVisible();
    await page.keyboard.press('Space');
    await expect(drawer.getByText(message, { exact: true })).toHaveCount(0);
  }
  await page.reload();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('kite_x402_proof_records_v1')!));
  expect(stored.map(({ id, source }: { id: string; source: string }) => [id, source])).toEqual([
    ['legacy', 'unverified'], ['demo', 'simulation'], ['report', 'reported'],
  ]);
});

test('keyboard users can correct a rejected file without exposing it or losing focus', async ({ page }) => {
  // Playwright turns on file chooser interception when the first listener is
  // added, asynchronously. Added together with the key press, a busy machine
  // let the real picker open and be dismissed first, and the test timed out.
  page.on('filechooser', () => {});
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  const opener = page.getByRole('button', { name: /^Proofs/ });
  await opener.press('Enter');
  const drawer = page.getByRole('dialog');
  const upload = drawer.getByRole('button', { name: 'Import', exact: true });
  const alert = drawer.getByRole('alert');
  const choose = async (json: string) => {
    await expect(upload).toBeFocused();
    const [picker] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Enter')]);
    await picker.setFiles({ name: 'receipt.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  };
  await choose('INVALID_PRIVATE_SIGNATURE_FIXTURE');
  await expect(alert).toContainText('Invalid JSON');
  await expect(upload).toHaveAccessibleDescription(/choose Import again/);
  expect(await page.content()).not.toContain('PRIVATE_SIGNATURE_FIXTURE');

  const address = '0x' + '12'.repeat(20);
  const receipt = {
    id: 'reported', timestamp: '2026-12-31T00:00:00Z', serviceName: 'weather', serviceDisplayName: 'Weather',
    endpointPath: '/weather', httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD',
    tokenAddress: address, amountFormatted: '1 pieUSD', amountRaw: '1000000000000000000',
    payerAddress: address, payToAddress: address, status: 'settled', responseStatus: 200,
    source: 'reported', txHash: '0x' + 'ab'.repeat(32),
  };
  await choose(JSON.stringify({ ...receipt, source: 'simulation' }));
  await expect(alert).toContainText('cannot report settlement');
  await expect(drawer.getByRole('button', { name: 'Export All' })).toHaveCount(0);
  await choose(JSON.stringify(receipt));
  await expect(alert).toHaveCount(0);
  await expect(drawer.getByRole('status')).toContainText('Imported 1');
  await expect(upload).toBeFocused();
  await expect(upload).not.toHaveAttribute('aria-describedby', /.+/);
  const details = drawer.getByRole('button', { name: 'Details for Weather' });
  for (let i = 0; i < 30 && !(await details.evaluate(el => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(details).toBeFocused();
  await page.keyboard.press('Space');
  await expect(drawer.getByText(/has not verified the transaction/)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
});

// A file input fires a bubbling "cancel" event when its picker is dismissed.
// The drawer took it for Escape on the dialog and closed, so choosing Import
// and then Cancel in the file picker threw the user out of the proof log.
test('dismissing the file picker keeps the proof log open', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  const opener = page.getByRole('button', { name: /^Proofs/ });
  await opener.click();
  const drawer = page.getByRole('dialog');
  const dismissed = page.evaluate(() => new Promise<boolean>((resolve) => {
    document.querySelector('dialog input[type=file]')!.addEventListener('cancel', (event) => resolve(event.bubbles), { once: true });
  }));
  // No file chooser listener: headless Chromium dismisses the picker as a user pressing Cancel would.
  await drawer.getByRole('button', { name: 'Import', exact: true }).click();
  expect(await dismissed).toBe(true);
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Import', exact: true })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
  await expect(opener).toBeFocused();
});
