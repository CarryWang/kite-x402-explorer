import { expect, test } from '@playwright/test';

test('builder fields expose their own required and invalid-format messages', async ({ page, baseURL }) => {
  // 只检查本地表单，无需访问目录上游或付款服务。
  await page.route('**/*', async route => {
    const { origin, pathname } = new URL(route.request().url());
    if (origin !== baseURL) return route.abort();
    if (pathname === '/api/services') return route.fulfill({ json: { services: [], registry: { source: 'demo' } } });
    if (pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Manifest Builder', exact: true }).click();
  await page.getByRole('button', { name: 'Blank', exact: true }).click();
  const base = page.getByRole('textbox', { name: 'Service base URL', exact: true });
  const example = page.getByRole('textbox', { name: 'Example request JSON', exact: true });

  await expect(base).not.toHaveAttribute('aria-invalid', 'true');
  await expect(example).not.toHaveAttribute('aria-invalid', 'true');
  await page.getByRole('combobox', { name: 'STATUS', exact: true }).selectOption('testnet');
  await expect(base).toHaveAttribute('aria-invalid', 'true');
  await expect(base).toHaveAccessibleDescription(/without the public https origin/i);
  await expect(example).toHaveAttribute('aria-invalid', 'true');
  await expect(example).toHaveAccessibleDescription(/no example_request/i);

  await base.fill('http://service.example.com');
  await example.fill('{');
  await expect(base).toHaveAccessibleDescription(/https/i);
  await expect(example).toHaveAccessibleDescription(/manifest keeps the last valid example/i);

  await base.fill('https://service.example.com');
  await example.fill('{"query":{"q":"kite"}}');
  await expect(base).not.toHaveAttribute('aria-invalid', 'true');
  await expect(example).not.toHaveAttribute('aria-invalid', 'true');
  await expect(base).toHaveAccessibleDescription('');
  await expect(example).toHaveAccessibleDescription('');

  await page.getByRole('button', { name: 'Add Endpoint', exact: true }).click();
  const [first, second] = await page.getByRole('textbox', { name: 'Example request JSON', exact: true }).all();
  await expect(first).toHaveAccessibleDescription('');
  await expect(second).toHaveAccessibleDescription(/no example_request/i);
});
