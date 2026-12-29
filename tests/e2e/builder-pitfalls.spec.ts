import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { load } from 'js-yaml';

test('endpoint pitfalls follow their row and can be replaced or omitted from YAML', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  const builder = page.getByRole('button', { name: 'Manifest Builder' });
  await builder.click();
  const notes = page.getByRole('textbox', { name: 'Endpoint pitfalls' });
  const preview = page.locator('pre');
  const submit = page.getByRole('button', { name: /submit/i });
  await expect(notes).toHaveValue(/4000 characters/);
  await notes.fill('x'.repeat(201));
  await expect(submit).toBeDisabled();
  await notes.fill('Send one task per call.');
  await expect(submit).toBeEnabled();
  await expect(preview).not.toContainText('4000 characters');

  await page.getByRole('button', { name: 'Add Endpoint' }).click();
  await expect(notes.last()).toHaveValue('');
  await notes.last().fill('Use UTC dates.');
  await notes.last().press('End');
  await notes.last().press('Enter');
  await notes.last().press('Enter');
  await notes.last().pressSequentially('Limit: 10, not 20.');
  await page.getByRole('button', { name: 'Remove endpoint 1' }).click();
  await page.getByRole('button', { name: 'Architecture & Docs' }).click();
  await builder.click();
  await expect(notes).toHaveValue('Use UTC dates.\nLimit: 10, not 20.');
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download', exact: true }).click();
  const yaml = await readFile(await (await pending).path(), 'utf8');
  expect(yaml).toBe(await preview.textContent());
  expect(load(yaml)).toMatchObject({
    endpoints: [{ path: '/v1/endpoint-2', pitfalls: ['Use UTC dates.', 'Limit: 10, not 20.'] }],
  });
  await notes.fill('   \n');
  await expect(preview).not.toContainText('pitfalls:');
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'AI', exact: true }).click();
  await expect(notes).toHaveValue(/4000 characters/);
});
