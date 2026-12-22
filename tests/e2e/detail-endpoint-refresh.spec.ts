import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('service details keep the selected method and path across directory refreshes', async ({ page, baseURL }) => {
  const service = INITIAL_SERVICES[0];
  const initial = service.endpoints[0];
  const get = { ...initial, method: 'GET', summary: 'Read the original sample result.' };
  const post = { ...initial, method: 'POST', summary: 'Submit the sample input.' };
  const updated = { ...post, summary: 'Submit the refreshed sample input.', price_usd: '0.006002' };
  const snapshots = [[get, post], [updated, get], [get]];
  let revision = 0;
  const start = new Date('2026-12-19T00:00:00Z');
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') {
      const endpoints = snapshots[Math.min(revision++, snapshots.length - 1)];
      return route.fulfill({ json: { services: [{ ...service, endpoints }], registry: { source: 'demo' } } });
    }
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Details & Spec' }).click();
  const detail = page.getByRole('dialog');
  const postButton = detail.getByRole('button', { name: `POST ${post.path}`, exact: true });
  const getButton = detail.getByRole('button', { name: `GET ${get.path}`, exact: true });
  await postButton.click();
  await expect(detail.getByText(post.summary, { exact: true })).toBeVisible();

  // 模拟同一来源轮询更新，包含重排、同路径的不同方法以及选中端点移除。
  await page.clock.fastForward(60_000);
  await expect.poll(() => revision).toBe(2);
  await expect(detail.getByText(updated.summary, { exact: true })).toBeVisible();
  await expect(detail.getByText('$0.006002', { exact: true })).toBeVisible();
  await expect(postButton).toHaveAttribute('aria-pressed', 'true');
  await expect(getButton).toHaveAttribute('aria-pressed', 'false');

  await page.clock.fastForward(60_000);
  await expect.poll(() => revision).toBe(3);
  await expect(postButton).toHaveCount(0);
  await expect(detail.getByText(get.summary, { exact: true })).toBeVisible();
  await expect(getButton).toHaveAttribute('aria-pressed', 'true');
});
