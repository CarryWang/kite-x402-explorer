// Playwright CLI callback. Start the real Vite app at 127.0.0.1:5214 first.
// 仅隔离目录、健康传输和外部网络，保留真实App的控件、筛选与浏览器键盘事件。
async (page) => {
  const origin = 'http://127.0.0.1:5214';
  const results = [];
  const pageErrors = [];
  let controlGeometry;
  const services = [
    ['alpha-data', 'Alpha Data', 'data', 'testnet', '0.003'],
    ['beta-ai', 'Beta AI', 'ai', 'testnet', '0.002'],
    ['zeta-data', 'Zeta Data', 'data', 'draft', '0.001'],
  ].map(([name, display_name, category, status, price]) => ({
    schema: 1, name, display_name, status,
    description: 'Synthetic offline directory control accessibility fixture.',
    maintainer: { github: 'fixture-maintainer' },
    base_url: `https://${name}.example`, network: 'eip155:2368',
    pay_to: `0x${'1'.repeat(40)}`,
    upstream: { name: 'Offline fixture', url: 'https://upstream.example' },
    endpoints: [{ method: 'GET', path: '/v1/data', summary: 'Read synthetic fixture data', example_request: {}, price_usd: price }],
    categories: [category], tags: ['controls'],
  }));
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/services') return route.fulfill({ json: {
      services, registry: { source: 'official', commit: null, fetchedAt: null, stale: false, errors: [] },
    } });
    if (url.pathname.startsWith('/api/')) return route.fulfill({
      status: 503, contentType: 'text/plain', body: 'Offline control fixture',
    });
    return route.continue();
  });
  await page.addInitScript(() => {
    if (location.origin !== 'http://127.0.0.1:5214') return;
    localStorage.clear();
    sessionStorage.clear();
    window.__directoryControlWalletCalls = 0;
    window.ethereum = { request: async () => {
      window.__directoryControlWalletCalls++;
      throw new Error('Wallet operations are outside the directory control regression');
    } };
  });
  const check = (value, message) => { if (!value) throw new Error(message); };
  const names = () => page.locator('.glass-card h3').allTextContents();
  const expectNames = async expected => {
    await page.waitForFunction(values => JSON.stringify([...document.querySelectorAll('.glass-card h3')].map(e => e.textContent)) === JSON.stringify(values), expected);
    check(JSON.stringify(await names()) === JSON.stringify(expected), 'visible services did not follow the existing query');
  };
  async function open() {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(origin);
    await page.getByText('Directory loaded.', { exact: true }).waitFor();
    await expectNames(['Zeta Data', 'Beta AI', 'Alpha Data']);
    // 使用原生下拉框关闭定时刷新，后续命名检查仍从实际浏览器可访问名称定位。
    await page.locator('main select').first().selectOption('0');
    await page.getByText('3 Probe unavailable', { exact: true }).waitFor();
    if (!controlGeometry) {
      controlGeometry = await page.locator('main input, main select').evaluateAll(elements => elements.map(element => {
        const box = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return { x: box.x, y: box.y, width: box.width, height: box.height,
          fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight };
      }));
    }
  }
  const group = name => page.getByRole('group', { name, exact: true });
  async function requireGroup(name) {
    check(await group(name).count() === 1, `${name} is not exposed as a named filter group`);
    return group(name);
  }
  async function pressed(container, name, expected) {
    check(await container.getByRole('button', { name, exact: true }).getAttribute('aria-pressed') === String(expected), `${name} does not announce its active state`);
  }
  async function scenario(name, run) {
    try {
      await open();
      await run();
      check(await page.evaluate(() => window.__directoryControlWalletCalls) === 0, 'unexpected wallet operation');
      results.push({ name, passed: true });
    } catch (error) {
      results.push({ name, passed: false, error: String(error) });
    } finally {
      await page.goto('about:blank');
    }
  }
  await scenario('existing search and clear behavior remains available', async () => {
    await page.getByPlaceholder('Search paid services, categories, endpoints, or tags...').fill('Alpha');
    await expectNames(['Alpha Data']);
    await page.getByRole('button', { name: 'Clear', exact: true }).click();
    await expectNames(['Zeta Data', 'Beta AI', 'Alpha Data']);
  });
  await scenario('search has a stable explicit accessible name while typing', async () => {
    const search = page.getByRole('textbox', { name: 'Search services', exact: true });
    check(await search.count() === 1, 'search has no explicit Search services accessible name');
    await search.fill('Beta');
    await expectNames(['Beta AI']);
    check(await page.getByRole('textbox', { name: 'Search services', exact: true }).inputValue() === 'Beta', 'typing changed the accessible control name');
  });
  await scenario('auto refresh is named and retains its native selection behavior', async () => {
    const select = page.getByRole('combobox', { name: 'Auto-refresh interval', exact: true });
    check(await select.count() === 1, 'auto-refresh select has no accessible name');
    await select.selectOption('15');
    check(await select.inputValue() === '15', 'auto-refresh selection did not update');
    await select.selectOption('0');
  });
  await scenario('sort is named and continues to order rendered services', async () => {
    const select = page.getByRole('combobox', { name: 'Sort services', exact: true });
    check(await select.count() === 1, 'sort select has no accessible name');
    await select.selectOption('name');
    await expectNames(['Alpha Data', 'Beta AI', 'Zeta Data']);
  });
  await scenario('category choices announce pressed state after native keyboard activation', async () => {
    const categories = await requireGroup('Category filters');
    await pressed(categories, 'All Categories', true);
    const data = categories.getByRole('button', { name: 'Datasets', exact: true });
    await data.focus();
    await page.keyboard.press('Space');
    await expectNames(['Zeta Data', 'Alpha Data']);
    await pressed(categories, 'Datasets', true);
    await pressed(categories, 'All Categories', false);
  });
  await scenario('service status choices announce the rendered selection', async () => {
    const statuses = await requireGroup('Service status filters');
    await pressed(statuses, 'all', true);
    await statuses.getByRole('button', { name: 'draft', exact: true }).click();
    await expectNames(['Zeta Data']);
    await pressed(statuses, 'draft', true);
    await pressed(statuses, 'all', false);
  });
  await scenario('health selection and reset announce all current filter values', async () => {
    const health = await requireGroup('Health filters');
    await pressed(health, 'all', true);
    await health.getByRole('button', { name: 'Probe unavailable', exact: true }).click();
    await expectNames(['Zeta Data', 'Beta AI', 'Alpha Data']);
    await pressed(health, 'Probe unavailable', true);
    await pressed(health, 'all', false);
    await page.getByRole('button', { name: 'Reset all filters', exact: true }).click();
    await pressed(health, 'all', true);
    await pressed(health, 'Probe unavailable', false);
    await pressed(await requireGroup('Category filters'), 'All Categories', true);
    await pressed(await requireGroup('Service status filters'), 'all', true);
    await expectNames(['Zeta Data', 'Beta AI', 'Alpha Data']);
  });
  return {
    results, controlGeometry, pageErrors,
    passed: results.filter(result => result.passed).length,
    failed: results.filter(result => !result.passed).length,
    actualAppDirectoryControls: true,
    componentsOrStylesReplaced: false,
    screenReaderDeviceAuditClaimed: false,
    realWalletRPCOrPayment: false,
  };
}
