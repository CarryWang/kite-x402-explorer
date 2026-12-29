import { expect, test } from '@playwright/test';

test('unfinished example JSON stays with its endpoint when an earlier row is removed', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'Manifest Builder' }).click();
  const blank = page.getByRole('button', { name: 'Blank', exact: true });
  await blank.click();
  await page.getByRole('button', { name: 'Add Endpoint' }).click();

  // Both rows have the same manifest value (no example_request), but different editor text.
  const editors = page.getByLabel('Example request JSON');
  await editors.first().fill('{"query":{"removed":');
  await editors.last().fill('{"query":{"city":');
  await page.getByRole('button', { name: 'Remove endpoint 1' }).click();
  await expect(page.getByLabel('Endpoint path')).toHaveValue('/v1/endpoint-2');
  await expect(editors).toHaveValue('{"query":{"city":');
  await expect(page.getByRole('alert')).toContainText('Not valid JSON');

  await page.getByLabel('Endpoint path').fill('/v1/weather');
  await expect(editors).toHaveValue('{"query":{"city":');
  await editors.fill('{"query":{"city":"Lisbon"}}');
  await expect(page.locator('pre')).toContainText('city: Lisbon');
  await expect(page.getByRole('alert')).toHaveCount(0);

  await editors.fill('{');
  page.once('dialog', dialog => dialog.accept());
  await blank.click();
  await expect(editors).toHaveValue('');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('preset changes protect incomplete JSON and edits restored after navigation', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  const builder = page.getByRole('button', { name: 'Manifest Builder' });
  const blank = page.getByRole('button', { name: 'Blank', exact: true });
  const defi = page.getByRole('button', { name: 'DeFi', exact: true });
  await builder.click();
  await blank.click();
  const editor = page.getByLabel('Example request JSON');
  await editor.fill('{"query":');
  const prompts: string[] = [];
  page.on('dialog', async dialog => {
    prompts.push(dialog.message());
    await dialog.dismiss();
  });
  await defi.click();
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toContain('DeFi');
  await expect(editor).toHaveValue('{"query":');
  await expect(page.getByRole('alert')).toContainText('Not valid JSON');

  await editor.clear();
  const path = page.getByLabel('Endpoint path');
  await path.fill('/v1/custom');
  await page.getByRole('button', { name: 'Architecture & Docs' }).click();
  await builder.click();
  await blank.click();
  expect(prompts).toHaveLength(2);
  await expect(path).toHaveValue('/v1/custom');

  await path.fill('/v1/resource');
  const tags = page.getByRole('textbox', { name: 'Search tags' });
  await tags.clear();
  await tags.fill('api, x402');
  await defi.click();
  expect(prompts).toHaveLength(2);
  await expect(page.locator('pre')).toContainText('oracle@defisentinel.io');
});

test('leaving the builder preserves unfinished JSON without exporting it', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  const builder = page.getByRole('button', { name: 'Manifest Builder' });
  const reopen = async () => {
    await page.getByRole('button', { name: 'Architecture & Docs' }).click();
    await builder.click();
  };
  await builder.click();
  const blank = page.getByRole('button', { name: 'Blank', exact: true });
  await blank.click();
  await page.getByRole('button', { name: 'Add Endpoint' }).click();
  const editors = page.getByLabel('Example request JSON');
  await editors.first().fill('{"query":{"removed":');
  await editors.last().fill('{"query":{"city":"Lisbon"}}');
  const pending = '{"query":{"city":"Oslo';
  await editors.last().fill(pending);
  await page.getByLabel('Endpoint path').last().fill('/v1/weather');
  await reopen();
  await expect(editors.first()).toHaveValue('{"query":{"removed":');
  await expect(editors.last()).toHaveValue(pending);
  await page.getByRole('button', { name: 'Remove endpoint 1' }).click();
  await reopen();
  await expect(editors).toHaveValue(pending);
  await expect(page.getByRole('alert')).toContainText('Not valid JSON');
  await expect(page.locator('pre')).toContainText('city: Lisbon');
  await expect(page.locator('pre')).not.toContainText('Oslo');

  await editors.fill(pending + '"}}');
  await reopen();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.locator('pre')).toContainText('city: Oslo');
  await editors.fill('{');
  page.once('dialog', dialog => dialog.accept());
  await blank.click();
  await reopen();
  await expect(editors).toHaveValue('');
});
