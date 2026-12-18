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

test('a same-name replacement can be re-probed before the previous check finishes', async ({ page, baseURL }) => {
  const original = INITIAL_SERVICES[0];
  const replacement = { ...original, display_name: 'Replacement weather', base_url: 'https://new.example' };
  let service = original;
  let probes = 0;
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const now = new Date('2026-12-18T00:00:00Z');
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 1000));
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') {
      return route.fulfill({ json: { services: [service], registry: { source: 'demo' } } });
    }
    if (pathname === '/api/probe/' + original.name) {
      const target = service;
      const request = ++probes;
      // Hold the original manual request and the replacement's first batch.
      if (request === 2 || request === 3) await pending;
      return route.fulfill({ json: {
        kind: 'observed', source: 'live', serviceName: target.name,
        checkedAt: now.toISOString(), endpoint: new URL('/healthz', target.base_url!).href,
        httpStatus: request === 4 ? 200 : 503, network: target.network,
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
  await page.clock.fastForward(59_000);
  await page.getByRole('button', { name: 'Details & Spec' }).click();
  const dialog = page.getByRole('dialog');
  const recheck = dialog.getByRole('button', { name: 'Re-probe' });
  try {
    await recheck.click();
    await expect.poll(() => probes).toBe(2);
    service = replacement;
    await page.clock.fastForward(1000);
    await expect(dialog.getByRole('heading', { name: replacement.display_name })).toBeVisible();
    await expect.poll(() => probes).toBe(3);
    await expect(recheck).toBeEnabled();
    await recheck.click();
    await expect(dialog.getByText('Healthy', { exact: true })).toBeVisible();
  } finally {
    release();
  }
  await page.keyboard.press('Escape');
  await expect(batch).toBeEnabled();
  await expect(page.getByText('1 Healthy', { exact: true })).toBeVisible();
  const stored = await page.evaluate(() => sessionStorage.getItem('kite_x402_health_cache_v1'));
  expect(JSON.parse(stored!)[original.name]).toMatchObject({
    endpointChecked: 'https://new.example/healthz', status: 'healthy',
  });
});
