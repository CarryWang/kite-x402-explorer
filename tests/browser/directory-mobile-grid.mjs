// Playwright CLI callback. Start the real Vite app at 127.0.0.1:5210 first.
// 仅隔离目录和健康探测传输；真实 App、目录和卡片布局保持原样。
async (page) => {
  const origin = 'http://127.0.0.1:5210';
  const results = [];
  const pageErrors = [];
  const samples = [];
  const services = ['a', 'b', 'c'].map((suffix) => ({
    schema: 1,
    name: `grid-service-${suffix}`,
    display_name: `Grid service ${suffix.toUpperCase()}`,
    description: 'Offline directory layout fixture with a normal short endpoint.',
    maintainer: { github: 'fixture-maintainer' },
    status: 'testnet',
    base_url: `https://grid-service-${suffix}.example`,
    network: 'eip155:2368',
    pay_to: `0x${'1'.repeat(40)}`,
    upstream: { name: 'Offline fixture', url: 'https://upstream.example' },
    endpoints: [{ method: 'GET', path: '/v1/data', summary: 'Read fixture data', example_request: {}, price_usd: '0.001' }],
    categories: ['data'],
    tags: ['layout'],
  }));
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => pageErrors.push(String(error)));
  await page.context().route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/services') {
      return route.fulfill({ json: {
        services,
        registry: { source: 'official', commit: null, fetchedAt: null, stale: false, errors: [] },
      } });
    }
    if (url.pathname.startsWith('/api/')) {
      return route.fulfill({ status: 503, json: { error: 'offline-layout-fixture' } });
    }
    return route.continue();
  });
  await page.addInitScript(() => {
    if (location.origin !== 'http://127.0.0.1:5210') return;
    localStorage.clear();
    sessionStorage.clear();
    window.__layoutWalletCalls = 0;
    window.ethereum = { request: async () => {
      window.__layoutWalletCalls++;
      throw new Error('Wallet operations are outside this layout regression');
    } };
  });
  const check = (value, message) => { if (!value) throw new Error(message); };
  const cards = () => page.locator('.glass-card').filter({
    has: page.getByRole('heading', { name: /^Grid service [ABC]$/ }),
  });
  // 小屏与桌面采用同一份有效目录和真实布局，不注入样式或替换组件。
  for (const [width, columns] of [[320, 1], [360, 1], [375, 1], [480, 1], [768, 1], [1440, 3]]) {
    try {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(origin);
      await page.getByText('Directory loaded.', { exact: true }).waitFor();
      await cards().last().waitFor();
      check(await cards().count() === 3, 'the valid three-service fixture did not load');
      await page.locator('select').first().selectOption('0');
      const measured = await cards().first().evaluate(first => {
        const grid = first.parentElement;
        const main = first.closest('main');
        const rect = main.getBoundingClientRect();
        const style = getComputedStyle(main);
        const bounds = element => {
          const box = element.getBoundingClientRect();
          return { x: box.x, y: box.y, width: box.width, height: box.height, right: box.right };
        };
        return {
          contentLeft: rect.left + parseFloat(style.paddingLeft),
          contentRight: rect.right - parseFloat(style.paddingRight),
          columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
          cards: [...grid.children].map(card => ({
            ...bounds(card), clientWidth: card.clientWidth, scrollWidth: card.scrollWidth,
            actions: [...card.querySelectorAll('button')].map(button => ({
              ...bounds(button), text: button.textContent.trim(),
            })),
          })),
        };
      });
      samples.push({ width, ...measured });
      check(measured.columns === columns, `unexpected ${measured.columns}-column layout at ${width}`);
      for (const card of measured.cards) {
        check(card.x >= measured.contentLeft - 0.75 && card.right <= measured.contentRight + 0.75,
          `card exceeds content bounds at ${width}: right=${card.right}, limit=${measured.contentRight}`);
        check(card.scrollWidth <= card.clientWidth + 1, `card contents overflow at ${width}`);
        check(card.actions.length === 2, 'both existing card actions must remain present');
        for (const button of card.actions) {
          check(button.x >= card.x && button.right <= card.right + 0.75,
            `${button.text} is clipped at ${width}`);
        }
      }
      for (const name of ['Details & Spec', 'Playground']) {
        const button = cards().first().getByRole('button', { name, exact: true });
        await button.focus();
        check(await button.evaluate(element => document.activeElement === element), `${name} lost keyboard focus`);
      }
      check(await page.evaluate(() => window.__layoutWalletCalls) === 0, 'unexpected wallet operation');
      results.push({ width, columns, passed: true });
    } catch (error) {
      results.push({ width, columns, passed: false, error: String(error) });
    } finally {
      await page.goto('about:blank');
    }
  }
  return {
    results, samples,
    passed: results.filter(result => result.passed).length,
    failed: results.filter(result => !result.passed).length,
    pageErrors,
    actualAppDirectoryAndCards: true,
    validDirectoryFixture: true,
    stylesInjected: false,
    realWalletRPCOrPayment: false,
  };
}
