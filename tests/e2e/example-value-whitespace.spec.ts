import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('service details preserve whitespace in displayed request examples', async ({ page, baseURL }) => {
  const query = 'first  value\nsecond line';
  const header = 'first   second';
  const sample = INITIAL_SERVICES[0];
  const service = {
    ...sample,
    endpoints: [{
      ...sample.endpoints[0],
      example_request: { query: { phrase: query, limit: 2 }, headers: { 'x-example-region': header } },
    }],
  };
  // 只从目录接口读取合成清单，不发送示例请求。
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') return route.fulfill({ json: { services: [service], registry: { source: 'demo' } } });
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Details & Spec', exact: true }).click();
  const dialog = page.getByRole('dialog');
  const rowValue = (key: string) => dialog.getByRole('row')
    .filter({ has: page.getByRole('cell', { name: key, exact: true }) })
    .getByRole('cell').nth(1);
  expect.soft(await rowValue('phrase').innerText()).toBe(query);
  expect.soft(await rowValue('x-example-region').innerText()).toBe(header);
  expect(await rowValue('limit').innerText()).toBe('2');
});
