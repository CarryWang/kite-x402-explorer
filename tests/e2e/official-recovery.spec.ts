import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

for (const failure of ['503', 'invalid manifests']) {
  test('Demo selection clears on Official ' + failure + ' and slow probes recover', async ({ page, baseURL }) => {
    const [demo, other] = INITIAL_SERVICES;
    const official = { ...demo, display_name: 'Official weather', base_url: 'https://official.example' };
    const now = new Date('2026-12-19T00:00:00Z');
    let phase: 'demo' | 'cold' | 'recovered' = 'demo';
    let release!: () => void;
    const slow = new Promise<void>(resolve => { release = resolve; });
    let officialProbes = 0;
    await page.clock.install({ time: now });
    await page.clock.pauseAt(new Date(now.getTime() + 1000));
    await page.route('**/*', async route => {
      const { origin, pathname } = new URL(route.request().url());
      if (origin !== baseURL) return route.abort();
      if (pathname === '/api/services') {
        if (phase === 'demo') return route.fulfill({ json: { services: [demo, other], registry: { source: 'demo' } } });
        if (phase === 'cold') return route.fulfill({
          status: failure === '503' ? 503 : 200,
          json: {
            services: failure === '503' ? [] : [{}],
            registry: { source: 'official', commit: null, stale: true, error: 'Registry unavailable' },
          },
        });
        return route.fulfill({ json: {
          services: [official], registry: { source: 'official', commit: 'a'.repeat(40), stale: false },
        } });
      }
      if (pathname.startsWith('/api/probe/')) {
        if (phase !== 'recovered') return route.fulfill({ status: 503, body: '' });
        officialProbes++;
        await slow;
        return route.fulfill({ json: {
          kind: 'observed', source: 'live', serviceName: official.name, checkedAt: now.toISOString(),
          endpoint: official.base_url + '/healthz', httpStatus: 200, network: official.network,
          asset: '0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A',
          networkMatched: true, assetMatched: true, facilitatorReachable: true,
        } });
      }
      if (pathname.startsWith('/api/')) return route.abort();
      return route.continue();
    });

    await page.goto('/');
    const batch = page.getByRole('button', { name: 'Probe All Healthz' });
    await expect(batch).toBeEnabled();
    await page.getByLabel('Auto-refresh interval').selectOption('0');
    const openPlayground = page.getByRole('button', { name: 'x402 Playground', exact: true });
    const openDirectory = page.getByRole('button', { name: 'Services Directory', exact: true });
    await openPlayground.click();
    const selector = page.getByRole('combobox').filter({ has: page.getByRole('option', { name: other.display_name }) });
    await selector.selectOption(other.name);
    await expect(selector).toHaveValue(other.name);
    await openDirectory.click();
    await page.getByRole('button', { name: 'Details & Spec' }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();

    phase = 'cold';
    await page.clock.fastForward(60_000);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('alert')).toContainText('Directory unavailable');
    await expect(page.getByText(demo.display_name, { exact: true })).toHaveCount(0);
    await openPlayground.click();
    await expect(page.getByText(/demo payment playground is unavailable/)).toBeVisible();
    await openDirectory.click();

    phase = 'recovered';
    try {
      await page.clock.fastForward(60_000);
      await expect(page.getByText(official.display_name, { exact: true })).toBeVisible();
      await expect.poll(() => officialProbes).toBe(1);
      await page.clock.fastForward(15_000);
      await expect(page.getByRole('button', { name: 'Probing Endpoints...' })).toBeDisabled();
    } finally {
      release();
    }
    await expect(batch).toBeEnabled();
    const cache = await page.evaluate(() => JSON.parse(sessionStorage.getItem('kite_x402_health_cache_v1') ?? '{}'));
    expect(cache[official.name]).toMatchObject({ endpointChecked: official.base_url + '/healthz', httpStatus: 200 });

    phase = 'demo';
    await page.clock.fastForward(45_000);
    await expect(page.getByText(demo.display_name, { exact: true })).toBeVisible();
    await openPlayground.click();
    await expect(selector).toHaveValue(demo.name);
  });
}
