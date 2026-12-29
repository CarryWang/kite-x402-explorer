export const makeDirectoryRefreshService = name => ({
  schema: 1, name, display_name: name, description: 'Offline directory refresh fixture',
  maintainer: { github: 'fixture' }, status: 'testnet', network: 'eip155:2368',
  pay_to: '0x1111111111111111111111111111111111111111',
  base_url: `https://${name}.example.invalid`, upstream: { name: 'Fixture', url: 'https://fixture.example.invalid' },
  categories: ['other'], endpoints: ['a', 'b'].map((part, i) => ({
    method: i ? 'POST' : 'GET', path: `/v1/${name}/${part}`, summary: `Fixture endpoint ${part}`,
    price_usd: i ? '0.002' : '0.001', example_request: i ? { body: { prompt: 'demo' } } : {},
  })),
});

// 真实App目录刷新回归：仅HTTP响应和浏览器时钟是夹具，不替换React或组件。
export async function runPlaygroundDirectoryRefresh(page, baseURL) {
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(10000);
  const origin = new URL(baseURL).origin;
  let services = [], directoryResponses = 0, forbiddenCalls = 0, blockedAssets = 0;
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.clock.install();
  await page.addInitScript(() => { localStorage.clear(); sessionStorage.clear(); });
  await page.context().route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin && url.pathname === '/api/services') {
      directoryResponses++;
      return route.fulfill({ json: { services, registry: { source: 'demo' } } });
    }
    if (url.origin === origin && url.pathname.startsWith('/api/probe/')) {
      return route.fulfill({ status: 503, json: { error: 'offline observation unavailable' } });
    }
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
      blockedAssets++;
      return route.fulfill({ contentType: 'text/css', body: '' });
    }
    forbiddenCalls++;
    return route.abort();
  });
  const alpha = () => makeDirectoryRefreshService('demo-alpha');
  const beta = () => makeDirectoryRefreshService('demo-beta');
  const serviceSelect = () => page.getByRole('combobox').nth(0);
  const endpointSelect = () => page.getByRole('combobox').nth(1);
  const read = async () => ({
    service: await serviceSelect().inputValue(), endpoint: await endpointSelect().inputValue(),
    endpointOptions: await endpointSelect().locator('option').allTextContents(),
    serviceOptions: await serviceSelect().locator('option').allTextContents(),
  });
  const equal = (actual, expected, reason) => {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${reason}: ${JSON.stringify({ actual, expected })}`);
  };
  const stableFrames = () => page.evaluate(() => new Promise(resolve => {
    let count = 0;
    const next = () => ++count === 4 ? resolve() : requestAnimationFrame(next);
    requestAnimationFrame(next);
  }));
  const open = async explicitEndpoint => {
    services = [alpha(), beta()];
    await page.goto(baseURL);
    await page.getByRole('heading', { name: 'demo-beta', exact: true }).waitFor();
    if (explicitEndpoint) {
      await page.getByRole('button', { name: 'Details & Spec', exact: true }).nth(1).click();
      await page.getByRole('dialog').getByRole('button', { name: /POST.*\/v1\/demo-beta\/b/ }).click();
      await page.getByRole('button', { name: 'Test in Playground', exact: true }).click();
    } else {
      await page.getByRole('button', { name: 'x402 Playground', exact: true }).click();
      await serviceSelect().selectOption('demo-beta');
    }
    await page.getByRole('heading', { name: /x402 Protocol Playground/ }).waitFor();
    await stableFrames();
  };
  const refresh = async next => {
    services = next;
    const before = directoryResponses;
    const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/services');
    await page.clock.fastForward(60001);
    await response;
    await stableFrames();
    if (directoryResponses <= before) throw new Error('real directory poll was not observed');
  };
  const results = [];
  const check = async (name, body) => {
    try { await body(); results.push({ name, passed: true }); }
    catch (error) { results.push({ name, passed: false, error: String(error.message), observation: await read().catch(() => null) }); }
  };
  await check('ordinary selection control', async () => {
    await open(false);
    await endpointSelect().selectOption('POST /v1/demo-beta/b');
    const state = await read();
    equal(state.service, 'demo-beta', 'service selection');
    equal(state.endpoint, 'POST /v1/demo-beta/b', 'endpoint selection');
  });
  await check('equivalent snapshot preserves selected endpoint', async () => {
    await open(false);
    await endpointSelect().selectOption('POST /v1/demo-beta/b');
    const before = await read();
    await refresh([alpha(), beta()]);
    equal(await read(), before, 'equivalent refresh');
  });
  await check('changed service prices reach the active playground', async () => {
    await open(false);
    const changed = beta(); changed.endpoints[0].price_usd = '0.25';
    await refresh([alpha(), changed]);
    equal((await read()).endpointOptions[0], 'GET /v1/demo-beta/a ($0.25)', 'refreshed price');
  });
  await check('removed endpoint falls back to a current endpoint', async () => {
    await open(false);
    await endpointSelect().selectOption('POST /v1/demo-beta/b');
    const changed = beta(); changed.endpoints = [changed.endpoints[0]];
    await refresh([alpha(), changed]);
    const state = await read();
    equal(state.endpoint, 'GET /v1/demo-beta/a', 'removed endpoint fallback');
    equal(state.endpointOptions, ['GET /v1/demo-beta/a ($0.001)'], 'current endpoint list');
  });
  await check('removed service uses a service from the refreshed directory', async () => {
    await open(false);
    await refresh([alpha()]);
    const state = await read();
    equal(state.service, 'demo-alpha', 'removed service fallback');
    equal(state.endpoint, 'GET /v1/demo-alpha/a', 'fallback endpoint belongs to current service');
  });
  await check('explicit detail endpoint uses its refreshed price', async () => {
    await open(true);
    equal((await read()).endpoint, 'POST /v1/demo-beta/b', 'explicit original endpoint');
    const changed = beta(); changed.endpoints[1].price_usd = '0.125';
    await refresh([alpha(), changed]);
    const state = await read();
    equal(state.endpoint, 'POST /v1/demo-beta/b', 'explicit route retained');
    equal(state.endpointOptions[1], 'POST /v1/demo-beta/b ($0.125)', 'explicit refreshed price');
  });
  await check('metadata-only snapshot preserves endpoint choice', async () => {
    await open(false);
    await endpointSelect().selectOption('POST /v1/demo-beta/b');
    const changed = beta(); changed.description = 'Updated description only';
    await refresh([alpha(), changed]);
    equal((await read()).endpoint, 'POST /v1/demo-beta/b', 'metadata-only refresh');
  });
  // 原钱包组件可被动生成隔离sandbox身份；测试不读取/导出临时key，也不触发任何签名按钮。
  return { passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length,
    results, directoryResponses, pageErrors, forbiddenCalls, blockedAssets,
    actualAppAndComponentsUnreplaced: true, onlyHTTPAndBrowserClockFixtures: true,
    walletButtonsSigningPaymentAndRPCInvoked: false, temporarySandboxKeyReadOrExported: false,
    physicalBrowserOrAssistiveDeviceClaimed: false };
}
