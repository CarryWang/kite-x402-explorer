import { expect, test } from '@playwright/test';
import { load } from 'js-yaml';
import { readFile } from 'node:fs/promises';

test('builder authors can replace and clear preset search tags in service.yaml', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  const builder = page.getByRole('button', { name: 'Manifest Builder' });
  await builder.click();
  const tags = page.getByRole('textbox', { name: 'Search tags' });
  const preview = page.locator('pre');
  const submit = page.getByRole('button', { name: /submit/i });
  await expect(tags).toHaveValue(/agent-tool/);
  await tags.fill('weather, Bad_Tag');
  await expect(submit).toBeDisabled();
  await tags.fill(Array.from({ length: 11 }, (_, i) => 'tag-' + i).join(','));
  await expect(submit).toBeDisabled();
  await tags.fill('weather, weather');
  await expect(submit).toBeDisabled();

  await tags.fill('');
  await tags.pressSequentially('weather, sea-level');
  await expect(submit).toBeEnabled();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download' }).click();
  const yaml = await readFile(await (await download).path(), 'utf8');
  expect(load(yaml)).toEqual(load(await preview.innerText()));
  expect(load(yaml)).toMatchObject({ tags: ['weather', 'sea-level'] });

  await page.getByRole('button', { name: 'Architecture & Docs' }).click();
  await builder.click();
  await expect(tags).toHaveValue('weather, sea-level');
  await tags.fill('  ');
  await expect(submit).toBeEnabled();
  expect(load(await preview.innerText())).not.toHaveProperty('tags');
  await tags.fill('  weather ,  sea-level  ');
  expect(load(await preview.innerText())).toMatchObject({ tags: ['weather', 'sea-level'] });
  await page.getByRole('button', { name: 'Blank', exact: true }).click();
  await expect(tags).toHaveValue('api, x402');
  expect(load(await preview.innerText())).toMatchObject({ tags: ['api', 'x402'] });
});
