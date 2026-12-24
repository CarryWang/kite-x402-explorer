import { expect, test } from '@playwright/test';

test('demo directory stays within cold-load budgets', async ({ browser, baseURL }) => {
  const samples = [];
  for (let run = 0; run < 3; run++) {
    const page = await browser.newPage({ baseURL, serviceWorkers: 'block' });
    try {
      await page.route('**/*', route => {
        const url = new URL(route.request().url());
        return url.origin === baseURL && !url.pathname.startsWith('/api/probe/')
          ? route.continue() : route.abort();
      });
      await page.goto('/', { waitUntil: 'commit' });
      await page.getByRole('button', { name: 'Details & Spec' }).first().waitFor();
      const ready = await page.evaluate(() => performance.now());
      await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
      const paint = await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0].startTime);
      samples.push({ paint, ready });
    } finally {
      await page.close();
    }
  }

  console.table(samples);
  for (const metric of ['paint', 'ready'] as const) {
    const median = samples.map(sample => sample[metric]).sort((a, b) => a - b)[1];
    const limit = metric === 'paint' ? 1000 : 1500;
    console.log(`${metric} median: ${median.toFixed(1)} ms (limit ${limit} ms)`);
    expect.soft(median, `Median ${metric} (ms)`).toBeLessThanOrEqual(limit);
  }
});
