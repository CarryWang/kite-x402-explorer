import { expect, test } from '@playwright/test';

test('a previous receipt copy cannot clear the newer copy feedback', async ({ page, baseURL }) => {
  const address = (digit: string) => `0x${digit.repeat(40)}`;
  const common = {
    timestamp: '2026-11-01T00:00:00Z',
    httpMethod: 'GET',
    network: 'eip155:2368',
    tokenSymbol: 'pieUSD',
    tokenAddress: address('4'),
    amountFormatted: '0.001 pieUSD',
    amountRaw: '1000',
    payerAddress: address('1'),
    payToAddress: address('5'),
    responseStatus: 200,
    status: 'simulated',
  };
  const records = [
    { ...common, id: 'receipt-one', serviceName: 'one', serviceDisplayName: 'First sample receipt', endpointPath: '/v1/one' },
    { ...common, id: 'receipt-two', serviceName: 'two', serviceDisplayName: 'Second sample receipt', endpointPath: '/v1/two' },
  ];
  // 合成证据只存到浏览器，剪贴板调用由替身统计，禁止访问外部服务。
  await page.addInitScript((fixtures) => {
    localStorage.setItem('kite_x402_proof_records_v1', JSON.stringify(fixtures));
    const clipboard: string[] = [];
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async (value: string) => { clipboard.push(value); } },
    });
    Object.defineProperty(window, 'fixtureClipboard', { value: clipboard });
  }, records);
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') return route.fulfill({ json: { services: [], registry: { source: 'demo' } } });
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });
  const time = new Date('2026-12-21T00:00:00Z');
  await page.clock.install({ time });
  await page.clock.pauseAt(new Date(time.getTime() + 1000));
  await page.goto('/');
  await page.getByRole('button', { name: /^Proofs/ }).click();
  const drawer = page.getByRole('dialog', { name: 'Persistent Proof Logs' });
  const copied = drawer.getByRole('button', { name: 'Copied!', exact: true });
  const copy = drawer.getByRole('button', { name: 'Copy JSON', exact: true });
  await drawer.getByText('First sample receipt', { exact: true }).click();
  await copy.click();
  await expect(copied).toBeVisible();
  await page.clock.runFor(1000);
  await drawer.getByText('Second sample receipt', { exact: true }).click();
  await copy.click();
  await expect(copied).toBeVisible();

  await page.clock.runFor(1001);
  await expect(copied).toBeVisible();
  await page.clock.runFor(1000);
  await expect(copy).toBeVisible();
  const paths = await page.evaluate(() =>
    (Reflect.get(window, 'fixtureClipboard') as string[])
      .map(value => JSON.parse(value).service.endpoint));
  expect(paths).toEqual(['/v1/one', '/v1/two']);
});
