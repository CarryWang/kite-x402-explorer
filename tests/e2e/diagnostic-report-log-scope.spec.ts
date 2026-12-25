import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test('downloads only the current diagnostic run logs while retaining the on-screen history', async ({ page, baseURL }) => {
  let facilitatorStatus = 503;
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    // 两轮都使用隔离的 HTTP 响应夹具，阶段标记来自真实组件产生的日志。
    if (origin === 'https://facilitator.pieverse.io' && pathname === '/v2/supported') {
      return route.fulfill({ status: facilitatorStatus, headers: { 'access-control-allow-origin': '*' } });
    }
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') return route.fulfill({ json: { services: [], registry: { source: 'demo' } } });
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Testnet E2E Suite', exact: true }).click();
  const run = page.getByRole('button', { name: 'Run All E2E Tests', exact: true });
  const runSuite = async () => {
    await run.click();
    await expect(run).toBeEnabled();
  };
  const downloadLogs = async (): Promise<string[]> => {
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download Report', exact: true }).click(),
    ]);
    const report = JSON.parse(await readFile(await download.path(), 'utf8'));
    expect(report.settlementVerified).toBe(false);
    return report.logs;
  };

  await runSuite();
  const first = await downloadLogs();
  expect(first.join('\n')).toContain('FAILED: Error: HTTP 503');

  facilitatorStatus = 504;
  await runSuite();
  const second = (await downloadLogs()).join('\n');
  expect(second).toContain('FAILED: Error: HTTP 504');
  await expect(page.getByText(/FAILED: Error: HTTP 503/)).toBeVisible();
  expect(second).not.toContain('FAILED: Error: HTTP 503');
  expect(second.match(/Starting Comprehensive Kite Testnet E2E Suite/g)).toHaveLength(1);

  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  expect(await downloadLogs()).toEqual([expect.stringContaining('Logs cleared.')]);
});
