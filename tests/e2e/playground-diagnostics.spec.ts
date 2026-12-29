import { readFile } from 'node:fs/promises';
import { expect, test, type Page, type Response } from '@playwright/test';

const demoPath = '/api/mock-x402/';

test.beforeEach(async ({ context, baseURL }) => {
  await context.route('**/*', async (route) => {
    const { origin, pathname } = new URL(route.request().url());
    const localApi = pathname === '/api/services' || pathname.startsWith(demoPath);
    // Also block the proxy and server probes because they can make outbound requests.
    if (origin !== baseURL || (pathname.startsWith('/api/') && !localApi)) {
      await route.abort('internetdisconnected');
      return;
    }
    await route.continue();
  });
});

function isDemoResponse(response: Response, status: number): boolean {
  return response.status() === status && new URL(response.url()).pathname.startsWith(demoPath);
}

async function startPlayground(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'x402 Playground', exact: true }).click();
  await expect(page.getByRole('heading', { name: /x402 Protocol Playground/ })).toBeVisible();
}

async function signDemoChallenge(page: Page) {
  const [challenge] = await Promise.all([
    page.waitForResponse((response) => isDemoResponse(response, 402)),
    page.getByRole('button', { name: '1. Send Call (No Auth)' }).click(),
  ]);
  expect(Boolean(await challenge.headerValue('payment-required'))).toBe(true);
  await page.getByRole('button', { name: '2. Sign Authorization' }).click();
}

async function readJsonDownload(page: Page, buttonName: string) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: buttonName, exact: true }).click(),
  ]);
  return JSON.parse(await readFile(await download.path(), 'utf8'));
}

async function exportPlaygroundReceipt(page: Page) {
  // Reload to verify that the production UI reads back the stored proof.
  await page.reload();
  await page.getByRole('button', { name: 'x402 Playground', exact: true }).click();
  await page.getByRole('button', { name: 'Audit Proof Logs' }).click();
  const batch = await readJsonDownload(page, 'Export All');
  expect(batch.count).toBe(1);
  return batch.receipts[0];
}

test('demo signs the local HTTP 402 challenge and exports a simulated response', async ({ page }) => {
  await startPlayground(page);
  await signDemoChallenge(page);
  const [response] = await Promise.all([
    page.waitForResponse((candidate) => isDemoResponse(candidate, 200)),
    page.getByRole('button', { name: '3. Settle & Execute' }).click(),
  ]);
  const header = await response.request().headerValue('payment-signature');
  expect(Boolean(header)).toBe(true);
  const { authorization } = JSON.parse(Buffer.from(header!, 'base64').toString());
  const pageContent = await page.content();
  for (const secret of [header!, authorization.r.slice(0, 14), authorization.s.slice(0, 14)]) {
    expect(pageContent.includes(secret)).toBe(false);
  }
  await expect(page.getByText('Signature hidden', { exact: true })).toBeVisible();
  expect(await response.headerValue('payment-response')).toBeNull();
  const body = await response.json();
  expect(body.settlement).toMatchObject({ simulated: true, settledOnChain: false });
  expect(body.settlement.txHash).toBeUndefined();
  await expect(page.getByText('HTTP 200 OK', { exact: true })).toBeVisible();
  const stored = await page.evaluate(() => localStorage.getItem('kite_x402_proof_records_v1')!);
  const [proof] = JSON.parse(stored);
  expect(stored.includes(header!)).toBe(false);
  expect(proof.signedAuthorizationPayload).toBeUndefined();
  expect(proof.responseBodySnippet).toBeUndefined();
  expect(Object.keys(proof.eip3009Details).sort()).toEqual(['from', 'nonce', 'to', 'validAfter', 'validBefore', 'value']);

  const receipt = await exportPlaygroundReceipt(page);
  expect(receipt.service.responseStatus).toBe(200);
  expect(receipt.verification).toMatchObject({ source: 'simulation', clientVerified: false });
  expect(receipt.payment.settlement).toMatchObject({ status: 'simulated', settled: false });
  expect(receipt.payment.settlement.txHash).toBeUndefined();
});

test('demo upstream failure exports a simulation without transaction evidence', async ({ page }) => {
  await startPlayground(page);
  await page.getByRole('combobox').filter({
    has: page.getByRole('option', { name: 'Upstream 502 (No Settle Guard)' }),
  }).selectOption('upstream-502');
  await signDemoChallenge(page);
  await page.getByRole('button', { name: '3. Settle & Execute' }).click();
  await expect(page.getByText('HTTP 502 Error', { exact: true })).toBeVisible();

  const receipt = await exportPlaygroundReceipt(page);
  expect(receipt.service.responseStatus).toBe(502);
  expect(receipt.verification).toMatchObject({ source: 'simulation', clientVerified: false });
  expect(receipt.payment.settlement).toMatchObject({ status: 'aborted_502', settled: false });
  expect(receipt.payment.settlement.txHash).toBeUndefined();
});

test('diagnostics keep unavailable network checks separate from offline signatures', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Testnet E2E Suite', exact: true }).click();
  const run = page.getByRole('button', { name: 'Run All E2E Tests' });
  await run.click();
  await expect(page.getByText('1/5 Passed', { exact: true })).toBeVisible();
  await expect(run).toBeEnabled();

  const report = await readJsonDownload(page, 'Download Report');
  expect(report.settlementVerified).toBe(false);
  expect(report.results.map(({ id, status, scope }: { id: string; status: string; scope?: string }) =>
    ({ id, status, scope }))).toEqual([
    { id: 'rpc-connectivity', status: 'failed', scope: undefined },
    { id: 'pieusd-domain-hash', status: 'failed', scope: undefined },
    { id: 'facilitator-ping', status: 'failed', scope: undefined },
    { id: 'eip3009-settlement', status: 'passed', scope: 'offline' },
    { id: 'zero-deduction-guard', status: 'blocked', scope: 'not-run' },
  ]);
});

test('legacy proof migration and file imports keep only unsigned evidence after reload', async ({ page }) => {
  const key = 'kite_x402_proof_records_v1';
  const marker = 'offline-authorization-marker';
  const payer = '0x' + '11'.repeat(20);
  const payTo = '0x' + '22'.repeat(20);
  const metadata = {
    from: payer, to: payTo, value: '1000', nonce: '0x' + '33'.repeat(32), validAfter: 0, validBefore: 60,
  };
  const legacy = {
    id: 'legacy', timestamp: '2026-12-20T00:00:00Z', serviceName: 'weather', serviceDisplayName: 'Legacy weather',
    endpointPath: '/v1/weather', httpMethod: 'GET', network: 'eip155:2368', tokenSymbol: 'pieUSD',
    tokenAddress: '0x' + '44'.repeat(20), amountFormatted: '1 pieUSD', amountRaw: '1000',
    payerAddress: payer, payToAddress: payTo, status: 'simulated', responseStatus: 200,
    signedAuthorizationPayload: marker, responseBodySnippet: marker, rawChallengeHeader: marker,
    eip3009Details: { ...metadata, v: 27, r: '0x' + 'aa'.repeat(32), s: '0x' + 'bb'.repeat(32) },
  };
  await page.goto('/');
  await page.evaluate(({ key, legacy }) => localStorage.setItem(key, JSON.stringify([legacy])), { key, legacy });
  await page.reload();
  const readLog = () => page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), key);
  await page.getByRole('button', { name: /^Proofs/ }).click();
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByText('Legacy weather', { exact: true })).toBeVisible();
  expect((await readLog())[0].eip3009Details).toEqual(metadata);
  expect(JSON.stringify(await readLog())).not.toContain(marker);
  await drawer.getByText('Legacy weather', { exact: true }).click();
  const single = await readJsonDownload(page, 'JSON Receipt');
  const batch = await readJsonDownload(page, 'Export All');
  expect(single.payment.authorization).toEqual({ nonce: metadata.nonce, validAfter: 0, validBefore: 60 });
  expect(batch.receipts).toEqual([single]);
  for (const output of [await drawer.innerHTML(), JSON.stringify(single), JSON.stringify(batch)]) {
    expect(output).not.toContain(marker);
    expect(output).not.toContain(legacy.eip3009Details.r.slice(0, 14));
    expect(output).not.toContain(legacy.eip3009Details.s.slice(0, 14));
  }

  await drawer.locator('input[type=file]').setInputFiles({
    name: 'import.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ ...legacy, id: 'imported', serviceDisplayName: 'Imported weather' })),
  });
  await expect(drawer.getByText('Imported weather', { exact: true })).toBeVisible();
  await page.reload();
  const stored = await readLog();
  expect(stored).toHaveLength(2);
  expect(JSON.stringify(stored)).not.toContain(marker);
  for (const proof of stored) {
    expect(proof.eip3009Details).toEqual(metadata);
    expect(proof.status).toBe('simulated');
    expect(proof.txHash).toBeUndefined();
  }
});

test('a blocked proof write warns separately from the current demo response', async ({ page }) => {
  const key = 'kite_x402_proof_records_v1';
  await startPlayground(page);
  await page.evaluate(key => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (name, value) {
      if (name === key && !sessionStorage.getItem('allowProofWrite')) {
        throw new DOMException('Blocked', 'QuotaExceededError');
      }
      write.call(this, name, value);
    };
  }, key);
  const warning = page.getByRole('alert').filter({ hasText: 'Proof not saved' });
  const reset = page.getByRole('button', { name: 'Reset Flow' });
  const send = page.getByRole('button', { name: '3. Settle & Execute' });
  const scenario = page.getByRole('combobox').filter({ has: page.getByRole('option', { name: 'Expired Signature Rejection' }) });
  for (const [mode, status] of [
    ['none', 'HTTP 200 OK'], ['fallback', 'HTTP 200 OK'],
    ['expired-sig', 'HTTP 400 Error'], ['upstream-502', 'HTTP 502 Error'],
  ] as const) {
    await scenario.selectOption(mode === 'fallback' ? 'none' : mode);
    await signDemoChallenge(page);
    if (mode === 'fallback') await page.route('**/api/mock-x402/**', route => route.abort(), { times: 1 });
    await send.click();
    await expect(page.getByText(status, { exact: true })).toBeVisible();
    await expect(warning).toBeVisible();
    expect(await page.evaluate(key => localStorage.getItem(key), key)).toBeNull();
    if (mode === 'upstream-502') {
      // The error scenario allows another attempt without a reset.
      await page.evaluate(() => sessionStorage.setItem('allowProofWrite', 'yes'));
      await send.click();
      await expect(warning).toHaveCount(0);
      expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key) || '[]'), key)).toHaveLength(1);
    }
    await reset.click();
    await expect(warning).toHaveCount(0);
  }

  // Release an in-flight response only after resetting the UI.
  await page.evaluate(() => sessionStorage.removeItem('allowProofWrite'));
  await scenario.selectOption('none');
  await signDemoChallenge(page);
  const pending = page.waitForEvent('request', request => new URL(request.url()).pathname.startsWith(demoPath));
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route('**/api/mock-x402/**', async route => {
    await gate;
    await route.continue();
  }, { times: 1 });
  await send.click();
  await pending;
  await reset.click();
  const failedWrite = page.waitForEvent('console', message => message.text().includes('Failed to write payment proof'));
  release();
  await failedWrite;
  await expect(page.getByRole('button', { name: '1. Send Call (No Auth)' })).toBeEnabled();
  await expect(warning).toHaveCount(0);
});

test('the inspector hides a demo response that echoes the signed request', async ({ page }) => {
  await startPlayground(page);
  await signDemoChallenge(page);
  await page.route('**/api/mock-x402/**', async route => {
    const header = await route.request().headerValue('payment-signature');
    expect(Boolean(header)).toBe(true);
    await route.fulfill({ json: { echo: header, note: 'echo-fixture' } });
  });
  await page.getByRole('button', { name: '3. Settle & Execute' }).click();
  await expect(page.getByText('HTTP 200 OK', { exact: true })).toBeVisible();
  await expect(page.getByText(/Response hidden because it contains signing data/)).toBeVisible();
  expect(await page.content()).not.toContain('echo-fixture');
});

test('invalid server challenges keep signing disabled and allow a fresh demo request', async ({ page }) => {
  await startPlayground(page);
  const send = page.getByRole('button', { name: '1. Send Call (No Auth)' });
  const sign = page.getByRole('button', { name: '2. Sign Authorization' });
  const alert = page.getByRole('alert').filter({ hasText: 'Challenge rejected' });
  for (const invalid of ['missing', 'scheme', 'status']) {
    await page.route('**/api/mock-x402/**', async route => {
      const response = await route.fetch();
      const headers: Record<string, string> = { 'payment-required': response.headers()['payment-required'] };
      const payload = JSON.parse(Buffer.from(headers['payment-required'], 'base64').toString());
      if (invalid === 'missing') delete headers['payment-required'];
      if (invalid === 'scheme') {
        payload.accepts[0].scheme = 'unsupported';
        headers['payment-required'] = Buffer.from(JSON.stringify(payload)).toString('base64');
      }
      await route.fulfill({ status: invalid === 'status' ? 200 : 402, headers, body: '{}' });
    }, { times: 1 });
    await send.click();
    await expect(alert).toBeVisible();
    await expect(sign).toBeDisabled();
    await expect(send).toBeEnabled();
  }
  await send.click();
  await expect(alert).toBeHidden();
  await expect(sign).toBeEnabled();
});

test('a failed connection can still use the validated offline demo', async ({ page }) => {
  await startPlayground(page);
  await page.route('**/api/mock-x402/**', route => route.abort(), { times: 1 });
  await page.getByRole('button', { name: '1. Send Call (No Auth)' }).click();
  await expect(page.getByText(/This offline demo requests a simulated authorization/)).toBeVisible();
  await expect(page.getByRole('button', { name: '2. Sign Authorization' })).toBeEnabled();
});
