import { expect, test } from '@playwright/test';

test('playground controls and the 402 inspector fit narrow screens', async ({ page }) => {
  await page.route('**/api/probe/**', route => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: 'x402 Playground', exact: true }).click();
  const main = page.getByRole('main');
  const reset = main.getByRole('button', { name: 'Reset Flow' });
  const send = main.getByRole('button', { name: '1. Send Call (No Auth)' });
  await expect(reset).toBeVisible();
  const checkWidth = async (width: number) => {
    await page.setViewportSize({ width, height: 812 });
    const outside = await main.locator('select, button, code').evaluateAll(controls =>
      controls.filter(el => {
        const box = el.getBoundingClientRect();
        return box.left < 0 || box.right > window.innerWidth;
      }).map(el => el.tagName === 'SELECT' ? (el as HTMLSelectElement).value : el.textContent));
    expect(outside, `controls outside the ${width}px viewport`).toEqual([]);
    expect(await main.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  };

  for (const width of [375, 768, 1280, 320]) await checkWidth(width);
  await main.getByRole('combobox').nth(1).selectOption('GET /v1/elevation');
  await send.click();
  const challenge = main.getByText('HTTP 402 Payment Required');
  await expect(challenge).toBeVisible();
  for (const width of [1280, 768, 375, 320]) await checkWidth(width);
  // A control can fit horizontally and still collapse to a column of letters.
  for (const item of [main.getByText('402 Captured'), main.getByRole('button', { name: 'View Audit Logs' })]) {
    const box = (await item.boundingBox())!;
    expect(box.width).toBeGreaterThan(box.height);
  }
  await reset.click();
  await expect(challenge).toBeHidden();
  await expect(send).toBeEnabled();
});
