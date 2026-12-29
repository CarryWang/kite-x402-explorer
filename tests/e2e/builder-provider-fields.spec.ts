import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { CORE_SCHEMA, load } from 'js-yaml';

test('builder authors can replace preset contact and upstream details throughout the submission', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Manifest Builder' }).click();
  const email = page.getByLabel(/Maintainer contact email/i);
  const name = page.getByLabel(/Upstream name/i);
  const key = page.getByLabel(/Requires API key/i);
  const submit = page.getByRole('button', { name: 'Submit PR to Kite' });
  const preview = page.locator('pre').first();

  await page.getByLabel(/Maintainer GitHub username/i).fill('weather-team');
  await page.getByLabel(/Upstream API URL/i).fill('https://weather.example.org');
  await expect(email).toHaveValue('dev@agentmatrix.xyz');
  await expect(key).toHaveValue('true');
  await email.fill('invalid');
  await expect(page.getByText('/maintainer/contact:')).toBeVisible();
  await email.fill('team@example.org');
  await name.fill('   ');
  await expect(page.getByText('/upstream/name:')).toBeVisible();
  await name.fill('Weather API');
  await key.selectOption('false');
  await expect(submit).toBeEnabled();

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download', exact: true }).click(),
  ]);
  const yaml = await readFile(await download.path(), 'utf8');
  expect(yaml).toBe(await preview.textContent());
  expect(load(yaml, { schema: CORE_SCHEMA })).toMatchObject({
    maintainer: { github: 'weather-team', contact: 'team@example.org' },
    upstream: { name: 'Weather API', url: 'https://weather.example.org', requires_api_key: false },
  });
  await submit.click();
  const guide = page.getByRole('dialog');
  await expect(guide).toContainText('| Upstream | Weather API (https://weather.example.org) |');
  await expect(guide).toContainText('**Upstream**: Weather API (https://weather.example.org)');
  await expect(guide).not.toContainText('agentmatrix.xyz');
  await page.keyboard.press('Escape');

  await email.fill('');
  await key.selectOption('');
  await expect(preview).not.toContainText('contact:');
  await expect(preview).not.toContainText('requires_api_key:');
  await expect(submit).toBeEnabled();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'DeFi', exact: true }).click();
  await expect(email).toHaveValue('oracle@defisentinel.io');
  await expect(name).toHaveValue('Sentinel Liquidity Graph Node');
  await expect(key).toHaveValue('false');
  await page.getByRole('button', { name: 'Blank', exact: true }).click();
  await expect(email).toHaveValue('');
  await expect(key).toHaveValue('');
  await key.selectOption('true');
  await expect(preview).toContainText('requires_api_key: true');
});

test('optional upstream terms survive export and can be removed without changing the API URL', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  const builder = page.getByRole('button', { name: 'Manifest Builder' });
  await builder.click();
  const terms = page.getByLabel(/Upstream terms URL/i);
  const preview = page.locator('pre').first();
  const submit = page.getByRole('button', { name: /submit/i });
  const api = 'https://api.weather.example.org';
  const url = 'https://weather.example.org/terms?lang=en&v=2#data';
  await page.getByLabel(/Upstream API URL/i).fill(api);
  await expect(terms).toHaveValue('');
  await terms.fill('http://weather.example.org/terms');
  await expect(submit).toBeDisabled();
  await expect(page.getByText('/upstream/terms_url:')).toBeVisible();
  await terms.fill(url);
  await page.getByRole('button', { name: 'Architecture & Docs' }).click();
  await builder.click();
  await expect(terms).toHaveValue(url);

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download', exact: true }).click(),
  ]);
  const yaml = await readFile(await download.path(), 'utf8');
  expect(yaml).toBe(await preview.textContent());
  expect(load(yaml, { schema: CORE_SCHEMA })).toMatchObject({
    upstream: { url: api, terms_url: url, requires_api_key: true },
  });
  await submit.click();
  const guide = page.getByRole('dialog');
  await expect(guide).toContainText(url);
  const href = await guide.getByRole('link').getAttribute('href');
  expect(new URL(href!).searchParams.get('value')).toBe(yaml);
  await page.keyboard.press('Escape');

  await terms.clear();
  await expect(preview).not.toContainText('terms_url:');
  await expect(page.getByLabel(/Upstream API URL/i)).toHaveValue(api);
  await expect(submit).toBeEnabled();
  await terms.fill(url);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Blank', exact: true }).click();
  await expect(terms).toHaveValue('');
});
