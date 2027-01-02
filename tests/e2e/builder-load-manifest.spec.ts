import { expect, test } from '@playwright/test';

const manifest = (payTo: string) => `# kept by hand
schema: 1
name: river-levels
display_name: River Levels
description: Current water levels for public river gauges, priced per call.
maintainer:
  github: river-dev
status: testnet
base_url: https://rivers.example.com
network: eip155:2368
pay_to: ${payTo}
upstream:
  name: Gauges
  url: https://gauges.example.com
endpoints:
  - method: GET
    path: /v1/level
    summary: Latest level for one gauge.
    price_usd: "0.001"
    example_request:
      query: { gauge: "42" }
    pitfalls: ["Unknown gauges return 404"]
  - method: GET
    path: /v1/history
    summary: Past levels for one gauge.
    price_usd: "0.002"
    example_request:
      query: { gauge: "7" }
categories: [data]
`;
const GOOD = manifest('"0x1111111111111111111111111111111111111111"');
const BAD = manifest('0x1111111111111111111111111111111111111111');

test('an existing service.yaml can be fixed and opened in the builder', async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: /Manifest Builder/ }).first().click();
  const slug = page.getByLabel(/SERVICE SLUG/);
  await expect(slug).toHaveValue('agent-reasoning-engine');

  await page.getByRole('button', { name: 'Load existing service.yaml' }).click();
  const file = page.getByLabel('CHOOSE A FILE');
  await file.setInputFiles({ name: 'service.yaml', mimeType: 'text/yaml', buffer: Buffer.from(BAD) });
  await expect(page.getByRole('alert')).toContainText('/pay_to: must be string');
  await expect(slug).toHaveValue('agent-reasoning-engine');

  // The rejected text stays editable, so the problem can be fixed in place.
  const text = page.getByLabel('OR PASTE ITS CONTENT');
  await expect(text).toHaveValue(BAD);
  await text.fill(GOOD);
  await page.getByRole('button', { name: 'Check and load' }).click();

  await expect(slug).toHaveValue('river-levels');
  await expect(text).toBeHidden();
  await expect(page.getByText('Loaded river-levels.')).toBeVisible();
  const examples = page.getByLabel('Example request JSON');
  await expect(examples).toHaveCount(2);
  await expect(examples.nth(0)).toHaveValue(/"42"/);
  await expect(examples.nth(1)).toHaveValue(/"7"/);
  await expect(page.locator('pre').filter({ hasText: 'name: river-levels' })).toContainText('Unknown gauges return 404');
});

test('loading over an edited draft asks first and then replaces the tag text too', async ({ page }) => {
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: /Manifest Builder/ }).first().click();
  const slug = page.getByLabel(/SERVICE SLUG/);
  const tags = page.getByLabel('Search tags');
  await tags.fill('mine, kept');

  const prompts: string[] = [];
  let answer = false;
  page.on('dialog', async (dialog) => {
    prompts.push(dialog.message());
    await (answer ? dialog.accept() : dialog.dismiss());
  });
  await page.getByRole('button', { name: 'Load existing service.yaml' }).click();
  const text = page.getByLabel('OR PASTE ITS CONTENT');
  await text.fill(GOOD.replace('categories: [data]', 'categories: [data]\ntags: [rivers, floods]'));
  await page.getByRole('button', { name: 'Check and load' }).click();
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toContain('river-levels');
  await expect(slug).toHaveValue('agent-reasoning-engine');
  await expect(tags).toHaveValue('mine, kept');
  await expect(text).toBeVisible();

  answer = true;
  await page.getByRole('button', { name: 'Check and load' }).click();
  expect(prompts).toHaveLength(2);
  await expect(slug).toHaveValue('river-levels');
  await expect(tags).toHaveValue('rivers, floods');
  await expect(page.getByLabel('Endpoint path')).toHaveCount(2);

  // The loaded file is the new starting point: switching presets right away asks nothing.
  await page.getByRole('button', { name: 'DeFi', exact: true }).click();
  expect(prompts).toHaveLength(2);
});

test('the load panel fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, (route) => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: /Manifest Builder/ }).first().click();
  await page.getByRole('button', { name: 'Load existing service.yaml' }).click();
  await page.getByLabel('OR PASTE ITS CONTENT').fill('nope: [');
  await page.getByRole('button', { name: 'Check and load' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  const box = (await page.getByRole('alert').boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(375);
});
