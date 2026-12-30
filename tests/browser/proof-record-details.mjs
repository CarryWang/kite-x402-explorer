// 合成记录只经过真实Storage适配器；不替换App、抽屉、React状态或钱包组件。
export async function runProofRecordDetails(page, baseURL) {
  const origin = new URL(baseURL).origin;
  const proofStoreName = 'kite_x402_proof_records_v1';
  const address = digit => `0x${digit.repeat(40)}`;
  const common = { timestamp: '2026-11-01T00:00:00Z', httpMethod: 'GET', network: 'eip155:2368',
    tokenSymbol: 'pieUSD', tokenAddress: address('4'), amountFormatted: '0.001 pieUSD', amountRaw: '1000',
    payerAddress: address('1'), payToAddress: address('5'), responseStatus: 200, status: 'simulated' };
  const records = [
    { ...common, id: 'detail-alpha', serviceName: 'alpha', serviceDisplayName: 'Alpha Disclosure Fixture', endpointPath: '/v1/alpha' },
    { ...common, id: 'detail-beta', serviceName: 'beta', serviceDisplayName: 'Beta Disclosure Fixture', endpointPath: '/v1/beta' },
  ];
  const initial = JSON.stringify(records), results = [], pageErrors = [];
  let forbiddenCalls = 0;
  page.setDefaultTimeout(5000);
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname === '/api/services') {
      return route.fulfill({ json: { services: [], registry: { source: 'official', commit: null, fetchedAt: null, stale: false, errors: [] } } });
    }
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) return route.abort();
    forbiddenCalls++;
    return route.abort();
  });
  await page.addInitScript(({ origin, proofStoreName, initial }) => {
    if (location.origin !== origin) return;
    localStorage.clear(); sessionStorage.clear(); localStorage.setItem(proofStoreName, initial);
  }, { origin, proofStoreName, initial });
  const equal = (actual, expected, reason) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${reason}: ${JSON.stringify({ actual, expected })}`);
  };
  const dialog = () => page.getByRole('dialog', { name: 'Persistent Proof Logs', exact: true });
  const card = record => dialog().getByText(record.serviceDisplayName, { exact: true }).locator('..').locator('..').locator('..').locator('..');
  const toggle = record => dialog().getByRole('button', { name: `Details for ${record.serviceDisplayName}: ${record.httpMethod} ${record.endpointPath}`, exact: true });
  const alpha = records[0], beta = records[1];
  const open = async () => {
    await page.locator('header.navbar').getByRole('button', { name: /^Proofs/ }).click();
    await dialog().waitFor();
  };
  const panel = async record => {
    const id = await toggle(record).getAttribute('aria-controls');
    if (!id) throw new Error('expanded disclosure has no controlled panel');
    const details = page.locator(`[id=${JSON.stringify(id)}]`);
    equal(await details.count(), 1, 'controlled panel is unique');
    equal(await details.isVisible(), true, 'controlled panel is visible');
    equal(await details.locator('..').getByText(record.serviceDisplayName, { exact: true }).count(), 1, 'panel belongs to the selected record');
    return id;
  };
  const scenario = async (name, run) => {
    let error;
    try {
      await page.goto(baseURL);
      await page.getByText('No directory entries.', { exact: true }).waitFor();
      await open();
      await run();
    } catch (failure) { error = String(failure.message); }
    const unchanged = await page.evaluate(({ proofStoreName, initial }) => localStorage.getItem(proofStoreName) === initial, { proofStoreName, initial });
    if (!unchanged) error = `${error || ''} stored records changed`;
    results.push({ name, passed: !error, ...(error ? { error } : {}) });
  };
  await scenario('pointer summary still expands and collapses the same record', async () => {
    await card(alpha).locator(':scope > div').first().click();
    equal(await card(alpha).locator(':scope > div').count(), 2, 'pointer expands details');
    await card(alpha).locator(':scope > div').first().click();
    equal(await card(alpha).locator(':scope > div').count(), 1, 'pointer collapses details');
  });
  await scenario('close and reopen retains the selected detail without changing records', async () => {
    await card(beta).locator(':scope > div').first().click();
    await dialog().getByRole('button', { name: 'Close proof logs', exact: true }).click();
    await open();
    equal(await card(beta).locator(':scope > div').count(), 2, 'existing reopen behavior');
    equal(await card(alpha).locator(':scope > div').count(), 1, 'other record remains collapsed');
  });
  await scenario('each disclosure has a record-specific name and collapsed state', async () => {
    for (const record of records) {
      equal(await toggle(record).count(), 1, 'one named disclosure for record');
      equal(await toggle(record).getAttribute('aria-expanded'), 'false', 'initial disclosure state');
    }
  });
  await scenario('Enter exposes expansion state and the controlled detail panel', async () => {
    await toggle(alpha).focus(); await toggle(alpha).press('Enter');
    equal(await toggle(alpha).getAttribute('aria-expanded'), 'true', 'Enter expands');
    await panel(alpha);
    equal(await toggle(alpha).evaluate(el => el === document.activeElement), true, 'focus stays on toggle');
  });
  await scenario('Space collapses a disclosure and removes its visible controlled panel', async () => {
    await toggle(alpha).focus(); await toggle(alpha).press('Space');
    const id = await panel(alpha);
    await toggle(alpha).press('Space');
    equal(await toggle(alpha).getAttribute('aria-expanded'), 'false', 'Space collapses');
    equal(await page.locator(`[id=${JSON.stringify(id)}]`).count(), 0, 'collapsed detail is removed');
    equal(await toggle(alpha).getAttribute('aria-controls'), null, 'no dangling control reference');
  });
  await scenario('record switches and filtering keep the state and panel relationship current', async () => {
    await toggle(alpha).press('Enter'); const alphaId = await panel(alpha);
    await toggle(beta).press('Enter'); const betaId = await panel(beta);
    equal(alphaId === betaId, false, 'record panel ids are distinct');
    equal(await toggle(alpha).getAttribute('aria-expanded'), 'false', 'previous record collapses');
    await dialog().getByPlaceholder('Search by service, endpoint, or txHash...', { exact: true }).fill('Beta Disclosure');
    await panel(beta);
    equal(await toggle(beta).getAttribute('aria-expanded'), 'true', 'filter retains expanded record');
  });
  return { passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length,
    results, pageErrors, forbiddenCalls, storedRecordsUnchanged: true, actualAppAndComponentsUnreplaced: true,
    onlyHTTPAndDisposableStorageFixtures: true, walletRPCSigningPaymentImportExportClipboardDeletionInvoked: false,
    settlementVerified: false, physicalAssistiveDeviceClaimed: false };
}
