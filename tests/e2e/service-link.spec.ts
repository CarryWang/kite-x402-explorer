import { expect, test } from '@playwright/test';
import { INITIAL_SERVICES } from '../../src/services/sample-services';

const [first, second] = INITIAL_SERVICES;

test.beforeEach(async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: {
      writeText: async (text: string) => { document.documentElement.dataset.copied = text; },
    } });
  });
});

test('a ?service= link opens that service, and the address follows the open dialog', async ({ page }) => {
  await page.goto(`/?service=${second.name}`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: second.display_name })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`\\?service=${second.name}$`));

  await dialog.getByRole('button', { name: 'Copy link' }).click();
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
  const copied = await page.evaluate(() => document.documentElement.dataset.copied);
  expect(new URL(copied!).searchParams.get('service')).toBe(second.name);

  await dialog.getByRole('button', { name: 'Close service details' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).not.toHaveURL(/service=/);

  await page.locator('.glass-card').filter({ has: page.getByRole('heading', { name: first.display_name, exact: true }) })
    .getByRole('button', { name: 'Details & Spec' }).click();
  await expect(page).toHaveURL(new RegExp(`\\?service=${first.name}$`));
  await page.reload();
  await expect(page.getByRole('dialog').getByRole('heading', { name: first.display_name })).toBeVisible();
});

test('a link to a service that is not listed says so', async ({ page }) => {
  await page.goto('/?service=no-such-service');
  await expect(page.getByText('The link asked for no-such-service, which is not in this directory.')).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).not.toHaveURL(/service=/);
});

test('a builder draft has no link, because it exists only in this browser', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: /Manifest Builder/ }).first().click();
  await page.getByRole('button', { name: /Simulate in Playground/ }).click();
  await page.getByRole('button', { name: 'Back to Services Directory' }).click();
  const card = page.locator('.glass-card').filter({ has: page.getByRole('heading', { name: 'Autonomous Reasoning & Decision Engine' }) });
  await card.getByRole('button', { name: 'Details & Spec' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Autonomous Reasoning & Decision Engine' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Copy link' })).toHaveCount(0);
  await expect(page).not.toHaveURL(/service=/);
});
