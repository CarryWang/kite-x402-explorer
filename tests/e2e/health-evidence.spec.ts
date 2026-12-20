import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

test('directory distinguishes service HTTP failures, blocked checks and expired observations', async ({page, baseURL}) => {
  const start = new Date('2026-12-20T00:00:00Z');
  const services = ['working', 'failing', 'blocked'].map(name => ({
    ...INITIAL_SERVICES[0], name, display_name: name + ' service', base_url: 'https://' + name + '.example',
  }));
  let probes = 0;
  await page.clock.install({time: start});
  await page.clock.pauseAt(new Date(start.getTime() + 1000));
  await page.route('**/*', async route => {
    const {origin, pathname} = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') {
      return route.fulfill({json: {services, registry: {source: 'official', stale: false}}});
    }
    if (pathname.startsWith('/api/probe/')) {
      probes++;
      const name = pathname.split('/').pop()!;
      const checkedAt = new Date(probes <= 3 ? start.getTime() : start.getTime() + 120_000).toISOString();
      if (name === 'blocked') return route.fulfill({status: 503, json: {
        kind: 'unavailable', source: 'none', reason: 'probe_busy', checkedAt, serviceName: name,
      }});
      return route.fulfill({status: name === 'failing' ? 502 : 200, json: {
        kind: 'observed', source: 'live', serviceName: name, checkedAt,
        endpoint: 'https://' + name + '.example/healthz', httpStatus: name === 'failing' ? 503 : 200,
        network: services[0].network, asset: '0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A',
        networkMatched: true, assetMatched: true, facilitatorReachable: true,
      }});
    }
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });

  await page.goto('/');
  await expect(page.getByText('1 Healthy', {exact: true})).toBeVisible();
  await page.getByLabel('Auto-refresh interval').selectOption('0');
  const filters = page.getByRole('group', {name: 'Health filters'});
  const filter = (name: string) => filters.getByRole('button', {name, exact: true});
  const cards = page.locator('.glass-card').filter({has: page.getByRole('button', {name: 'Details & Spec'})});
  const dialog = page.getByRole('dialog');
  const average = page.getByText(/Avg Latency/).locator('strong');
  await expect(average).toHaveText('1ms');

  for (const [label, name, explanation] of [
    ['Service error', 'failing', 'Service returned HTTP 503'],
    ['Probe unavailable', 'blocked', 'Probe unavailable: probe busy'],
  ]) {
    await filter(label).click();
    await expect(filter(label)).toHaveAttribute('aria-pressed', 'true');
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText(name + ' service');
    await expect(cards.locator('.status-pill')).toContainText(label);
    await expect(cards.locator('.status-pill')).not.toContainText('ms');
    await cards.getByRole('button', {name: 'Details & Spec'}).click();
    await expect(dialog).toContainText(explanation);
    await expect(dialog.getByText('Not verified', {exact: false})).toHaveCount(2);
    await page.keyboard.press('Escape');
  }

  await filter('Healthy').click();
  await cards.getByRole('button', {name: 'Details & Spec'}).click();
  await page.clock.fastForward(118_999);
  await expect(dialog.getByText('Healthy', {exact: true})).toBeVisible();
  await page.clock.fastForward(1);
  await expect(dialog.getByText('Stale', {exact: true})).toBeVisible();
  await expect(dialog).toContainText('two minutes old');
  await expect(dialog.getByText('Reachable', {exact: true})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(cards).toHaveCount(0);
  await expect(average).toHaveText('--');
  await filter('Stale').click();
  await expect(cards).toHaveCount(2);
  expect(probes).toBe(3);
  await cards.filter({hasText: 'working service'}).getByRole('button', {name: 'Details & Spec'}).click();
  await dialog.getByRole('button', {name: 'Re-probe'}).click();
  await expect(dialog.getByText('Healthy', {exact: true})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(cards).toHaveCount(1);
  await expect(average).toHaveText('1ms');
  expect(probes).toBe(4);
});
