import { expect, test } from '@playwright/test';

/**
 * Verifies the accessible disclosure behavior of proof detail toggles in the Proofs drawer.
 *
 * The test seeds two proof records into localStorage, opens the Proofs drawer, and checks that:
 * - each toggle exposes an accessible name and starts collapsed (`aria-expanded="false"`);
 * - expanding a toggle sets `aria-expanded="true"` and associates it with a visible panel via `aria-controls`;
 * - toggling with Enter/Space collapses the panel and removes the `aria-controls` relationship;
 * - expanding one proof does not affect the expansion state of sibling toggles.
 */
test('proof detail toggles expose a name, expansion state, and panel relationship', async ({ page }) => {
  await page.addInitScript(() => {
    const common = {
      timestamp: '2026-12-01T00:00:00Z', network: 'eip155:2368', status: 'simulated',
      tokenSymbol: 'pieUSD', tokenAddress: '0x' + '1'.repeat(40), amountRaw: '1000',
      amountFormatted: '0.001', payerAddress: '0x' + '2'.repeat(40), payToAddress: '0x' + '3'.repeat(40),
      responseStatus: 200,
    };
    localStorage.setItem('kite_x402_proof_records_v1', JSON.stringify([
      { ...common, id: 'a', serviceName: 'alpha-api', serviceDisplayName: 'Alpha', httpMethod: 'GET', endpointPath: '/v1/alpha' },
      { ...common, id: 'b', serviceName: 'beta-api', serviceDisplayName: 'Beta', httpMethod: 'POST', endpointPath: '/v1/beta' },
    ]));
  });
  await page.goto('/');
  await page.getByRole('button', { name: /^Proofs/ }).click();
  const drawer = page.getByRole('dialog');

  const alpha = drawer.getByRole('button', { name: 'Details for Alpha: GET /v1/alpha', exact: true });
  const beta = drawer.getByRole('button', { name: 'Details for Beta: POST /v1/beta', exact: true });
  await expect(alpha).toBeVisible();
  await expect(alpha).toHaveAttribute('aria-expanded', 'false');
  await expect(alpha).not.toHaveAttribute('aria-controls', /.*/);
  await expect(beta).toHaveAttribute('aria-expanded', 'false');

  await alpha.focus();
  await page.keyboard.press('Enter');
  await expect(alpha).toHaveAttribute('aria-expanded', 'true');
  const panelId = await alpha.getAttribute('aria-controls');
  expect(panelId).toBeTruthy();
  await expect(drawer.locator(`#${panelId}`)).toBeVisible();
  await expect(beta).toHaveAttribute('aria-expanded', 'false');

  await page.keyboard.press('Space');
  await expect(alpha).toHaveAttribute('aria-expanded', 'false');
  await expect(alpha).not.toHaveAttribute('aria-controls', /.*/);
  await expect(drawer.locator(`#${panelId}`)).toHaveCount(0);
});
