// Playwright CLI callback. Start the real Vite app at 127.0.0.1:5198 first.
// 只隔离目录和外部网络；实际 App、导航组件和浏览器原生键盘事件不替换。
async (page) => {
  const origin = 'http://127.0.0.1:5198';
  const results = [];
  const pageErrors = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/services') {
      return route.fulfill({ json: {
        services: [],
        registry: { source: 'official', commit: null, fetchedAt: null, stale: false, errors: [] },
      } });
    }
    if (url.pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });
  await page.addInitScript(() => {
    if (location.origin !== 'http://127.0.0.1:5198') return;
    localStorage.clear();
    sessionStorage.clear();
    window.__navbarWalletCalls = 0;
    window.ethereum = { request: async () => {
      window.__navbarWalletCalls++;
      throw new Error('Wallet operations are outside this keyboard regression');
    } };
  });
  const brand = () => page.locator('.brand');
  const directory = () => page.getByRole('button', { name: 'Services Directory', exact: true });
  const check = (value, message) => { if (!value) throw new Error(message); };
  const focused = () => brand().evaluate(element => document.activeElement === element);
  async function open() {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(origin);
    await page.getByText('No directory entries.', { exact: true }).waitFor();
  }
  async function openDocs() {
    await open();
    await page.getByRole('button', { name: 'Architecture & Docs', exact: true }).click();
    check((await directory().getAttribute('class')).includes('nav-item') &&
      !(await directory().getAttribute('class')).includes('active'), 'setup did not leave the directory');
  }
  async function returnedToDirectory() {
    await page.getByText('No directory entries.', { exact: true }).waitFor();
    check((await directory().getAttribute('class')).includes('active'), 'brand did not return to the directory');
    check(await page.evaluate(() => window.__navbarWalletCalls) === 0, 'unexpected wallet operation');
  }
  async function scenario(name, run) {
    try {
      await run();
      results.push({ name, passed: true });
    } catch (error) {
      results.push({ name, passed: false, error: String(error) });
    } finally {
      await page.goto('about:blank');
    }
  }
  await scenario('brand participates in forward and reverse keyboard focus order', async () => {
    await open();
    await page.keyboard.press('Tab');
    check(await focused(), 'the first Tab skips the brand return control');
    const outline = await brand().evaluate(element => {
      const style = getComputedStyle(element);
      return { width: parseFloat(style.outlineWidth), style: style.outlineStyle };
    });
    check(outline.width >= 2 && outline.style !== 'none', 'keyboard focus is not visibly indicated');
    await page.keyboard.press('Tab');
    check(await directory().evaluate(element => document.activeElement === element), 'next Tab must reach the existing directory button');
    await page.keyboard.press('Shift+Tab');
    check(await focused(), 'reverse Tab skips the brand return control');
  });
  for (const width of [1440, 480]) {
    for (const key of ['Enter', 'Space']) {
      await scenario(`${key} returns from Docs to Directory at width ${width}`, async () => {
        await openDocs();
        // 先在完整导航中进入文档，再缩窄窗口，保留真实应用当前页状态。
        await page.setViewportSize({ width, height: 900 });
        await brand().focus();
        check(await focused(), 'the brand return control cannot receive keyboard focus');
        await page.keyboard.press(key);
        await returnedToDirectory();
      });
    }
  }
  await scenario('existing mouse return behavior remains available', async () => {
    await openDocs();
    await brand().click();
    await returnedToDirectory();
  });
  return {
    results,
    passed: results.filter(result => result.passed).length,
    failed: results.filter(result => !result.passed).length,
    pageErrors,
    actualAppAndNavbar: true,
    mockedDirectoryOnly: true,
    realWalletRPCOrPayment: false,
  };
}
