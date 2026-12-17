import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('directory polling preserves the probe schedule and respects Off', async ({ page, baseURL }) => {
  const service = INITIAL_SERVICES[0];
  let revision = 0;
  let probes = 0;
  let releaseManual!: () => void;
  const manualPending = new Promise<void>(resolve => { releaseManual = resolve; });
  const start = new Date('2026-12-16T00:00:00Z');
  await page.clock.install({ time: start });
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') {
      revision++;
      return route.fulfill({ json: {
        services: [{ ...service, display_name: 'Weather snapshot ' + revision }],
        registry: { source: 'demo' },
      } });
    }
    if (pathname === '/api/probe/' + service.name) {
      probes++;
      if (probes === 3) await manualPending;
      return route.fulfill({ status: 503, json: {
        kind: 'unavailable', source: 'none', reason: 'probe_busy',
        serviceName: service.name, checkedAt: start.toISOString(),
      } });
    }
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });

  await page.goto('/');
  const interval = page.getByLabel('Auto-refresh interval');
  const manual = page.getByRole('button', { name: 'Probe All Healthz' });
  await expect(page.getByText('Weather snapshot 1')).toBeVisible();
  await expect(manual).toBeEnabled();
  expect(probes).toBe(1);

  // Offset the 60s probe timer from the directory's minute boundary.
  await page.clock.fastForward(10_000);
  await interval.selectOption('60');
  await page.clock.fastForward(50_000);
  await expect(page.getByText('Weather snapshot 2')).toBeVisible();
  await expect(manual).toBeEnabled();
  expect(probes).toBe(1);
  await page.clock.fastForward(10_000);
  await expect.poll(() => probes).toBe(2);
  await expect(manual).toBeEnabled();

  await interval.selectOption('0');
  await page.clock.fastForward(50_000);
  await expect(page.getByText('Weather snapshot 3')).toBeVisible();
  await expect(manual).toBeEnabled();
  expect(probes).toBe(2);

  // Start a recheck one second before the next directory poll, inside the probe timeout.
  await page.clock.fastForward(59_000);
  await manual.click();
  try {
    await expect.poll(() => probes).toBe(3);
    await page.clock.fastForward(1_000);
    await expect(page.getByText('Weather snapshot 4')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Probing Endpoints...' })).toBeDisabled();
  } finally {
    releaseManual();
  }
  await expect(manual).toBeEnabled();
  expect(probes).toBe(3);
});

test('reload only restores health for the same directory source', async ({ page, baseURL }) => {
  const service = INITIAL_SERVICES[0];
  let source = 'demo';
  let gate = Promise.resolve();
  const now = new Date('2026-12-17T00:00:00Z');
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1000));
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') {
      return route.fulfill({ json: { services: [service], registry: { source } } });
    }
    if (pathname === '/api/probe/' + service.name) {
      await gate;
      return route.fulfill({ json: {
        kind: 'observed', source: 'live', serviceName: service.name,
        checkedAt: now.toISOString(), endpoint: new URL('/healthz', service.base_url!).href,
        httpStatus: 200, network: service.network, asset: '0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A',
        networkMatched: true, assetMatched: true, facilitatorReachable: true,
      } });
    }
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });

  await page.goto('/');
  const healthy = page.getByText('1 Healthy', { exact: true });
  await expect(healthy).toBeVisible();

  for (source of ['demo', 'official']) {
    let release!: () => void;
    gate = new Promise<void>(resolve => { release = resolve; });
    try {
      await page.reload();
      await expect(page.getByRole('button', { name: 'Probing Endpoints...' })).toBeDisabled();
      if (source === 'demo') {
        await expect(healthy).toBeVisible();
      } else {
        await expect(page.getByText('Unchecked', { exact: true })).toBeVisible();
        await expect(page.getByText('0 Healthy', { exact: true })).toBeVisible();
        const stored = await page.evaluate(() => sessionStorage.getItem('kite_x402_health_cache_v1'));
        expect(JSON.parse(stored ?? '{}')).toEqual({});
      }
    } finally {
      release();
    }
    await expect(page.getByRole('button', { name: 'Probe All Healthz' })).toBeEnabled();
    await expect(healthy).toBeVisible();
  }
});
