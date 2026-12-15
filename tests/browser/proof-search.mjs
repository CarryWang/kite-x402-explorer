// 合成日志通过真实localStorage读取路径进入App，不替换组件或React状态。
async (page) => {
  const origin = 'http://127.0.0.1:5226';
  const proofStoreName = 'kite_x402_proof_records_v1';
  const address = (digit) => `0x${digit.repeat(40)}`;
  const txHash = `0x${'a'.repeat(64)}`;
  const common = {
    timestamp: '2026-11-01T00:00:00Z',
    httpMethod: 'GET',
    network: 'eip155:2368',
    tokenSymbol: 'pieUSD',
    tokenAddress: address('4'),
    amountFormatted: '0.001 pieUSD',
    amountRaw: '1000',
    payToAddress: address('5'),
    responseStatus: 200,
  };
  // 全部为隔离浏览器中的虚构记录；没有settled状态、私钥或签名授权。
  const proofs = [
    { ...common, id: 'fixture-alpha', serviceName: 'alpha', serviceDisplayName: 'Alpha Simulated Fixture', endpointPath: '/v1/alpha', payerAddress: address('1'), status: 'simulated', txHash },
    { ...common, id: 'fixture-beta', serviceName: 'beta', serviceDisplayName: 'Beta Expired Fixture', endpointPath: '/v1/beta', payerAddress: address('2'), status: 'expired_sig' },
    { ...common, id: 'fixture-gamma', serviceName: 'gamma', serviceDisplayName: 'Gamma Aborted Fixture', endpointPath: '/v1/gamma', payerAddress: address('3'), status: 'aborted_502', responseStatus: 502 },
  ];
  const storageJson = JSON.stringify(proofs);
  const names = proofs.map((proof) => proof.serviceDisplayName);
  const service = {
    schema: 1, name: 'offline-data', display_name: 'Offline Directory Fixture',
    status: 'testnet', description: 'Synthetic offline proof search fixture.',
    maintainer: { github: 'fixture-maintainer' }, base_url: 'https://offline.example',
    network: 'eip155:2368', pay_to: address('1'),
    upstream: { name: 'Offline', url: 'https://upstream.example' },
    endpoints: [{ method: 'GET', path: '/v1/data', summary: 'Read offline fixture data', example_request: {}, price_usd: '0.003' }],
    categories: ['data'], tags: ['fixture'],
  };
  const results = [];
  const pageErrors = [];
  let forbiddenCalls = 0;
  let storageSha256;
  page.setDefaultTimeout(4000);
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.context().route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (/rpc|facilitator/.test(url.hostname) || url.pathname.startsWith('/api/mock-x402')) forbiddenCalls++;
    if (url.origin !== origin) return route.abort();
    if (url.pathname === '/api/services') {
      return route.fulfill({ json: { services: [service], registry: { source: 'official', commit: null, fetchedAt: null, stale: false, errors: [] } } });
    }
    if (url.pathname.startsWith('/api/')) return route.fulfill({ status: 503, body: 'Offline proof search regression' });
    return route.continue();
  });
  await page.addInitScript(({ origin, proofStoreName, storageJson }) => {
    if (location.origin !== origin) return;
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem(proofStoreName, storageJson);
    window.__proofSearchWalletCalls = 0;
    window.ethereum = { request: async () => {
      window.__proofSearchWalletCalls++;
      throw new Error('Proof search must not access a wallet');
    } };
  }, { origin, proofStoreName, storageJson });

  const check = (value, message) => { if (!value) throw new Error(message); };
  const heading = () => page.getByRole('heading', { name: 'Persistent Proof Logs', exact: true });
  const toolbar = () => heading().locator('..').locator('..').locator('..').locator('..');
  const drawer = () => toolbar().locator('..');
  const input = () => page.getByPlaceholder('Search by service, endpoint, or txHash...', { exact: true });

  async function openDrawer() {
    const trigger = page.locator('header.navbar').getByRole('button', { name: /^Proofs/ });
    await trigger.focus();
    await page.keyboard.press('Enter');
    await heading().waitFor();
  }

  async function matched(expected) {
    for (const name of names) {
      await drawer().getByText(name, { exact: true }).waitFor({
        state: expected.includes(name) ? 'visible' : 'hidden',
      });
    }
  }

  async function search(query, expected) {
    await input().fill(query);
    await matched(expected);
  }

  async function scenario(name, run) {
    let failure;
    let proof = {};
    try {
      await page.setViewportSize({ width: 1440, height: 1100 });
      await page.goto(origin);
      await page.getByText('Directory loaded.', { exact: true }).waitFor();
      await openDrawer();
      await matched(names);
      storageSha256 = await page.evaluate(async (key) => {
        const data = new TextEncoder().encode(localStorage.getItem(key));
        const digest = await crypto.subtle.digest('SHA-256', data);
        return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
      }, proofStoreName);
      proof = await run();
    } catch (error) {
      failure = String(error);
    }
    // 搜索与关闭抽屉不得改写日志；即便匹配断言失败，也要核对原始存储字节。
    const storageUnchanged = await page.evaluate(({ key, expected }) => localStorage.getItem(key) === expected, { key: proofStoreName, expected: storageJson });
    const walletCalls = await page.evaluate(() => window.__proofSearchWalletCalls);
    if (!storageUnchanged || walletCalls !== 0 || forbiddenCalls !== 0) failure = 'Storage or no-payment invariant failed';
    results.push({ name, passed: !failure, ...(failure ? { error: failure } : proof), storageUnchanged });
    await page.goto('about:blank');
  }

  await scenario('existing exact, mixed-case, empty and unmatched searches preserve their results', async () => {
    for (const query of ['Alpha Simulated Fixture', 'aLpHa', '/v1/alpha', txHash, address('1')]) {
      await search(query, [names[0]]);
    }
    await search('   ', names);
    await search('not-a-stored-record', []);
    await search('', names);
    return { existingSearchesPreserved: true };
  });

  for (const [field, query, index] of [
    ['service', '  Alpha Simulated Fixture  ', 0],
    ['endpoint', '\u00a0/v1/beta\u00a0', 1],
    ['transaction hash', `  ${txHash.toUpperCase()}  `, 0],
    ['payer address', `  ${address('3')}  `, 2],
  ]) {
    await scenario(`surrounding whitespace is ignored for ${field}`, async () => {
      await search(query, [names[index]]);
      return { searchedField: field, matchedService: names[index] };
    });
  }

  await scenario('status selection remains intersected with the normalized search', async () => {
    await drawer().getByRole('button', { name: 'Expired', exact: true }).click();
    await matched([names[1]]);
    await search('  beta  ', [names[1]]);
    await drawer().getByRole('button', { name: 'Simulated', exact: true }).click();
    await matched([]);
    await search('  alpha  ', [names[0]]);
    await drawer().getByRole('button', { name: 'All', exact: true }).click();
    await matched([names[0]]);
    return { statusAndSearchIntersected: true };
  });

  await scenario('the raw input and selected status survive drawer close and reopen', async () => {
    const raw = '  Alpha  ';
    await input().fill(raw);
    await drawer().getByRole('button', { name: 'Simulated', exact: true }).click();
    check(await input().inputValue() === raw, 'search rewrites the input value');
    await toolbar().getByRole('button').last().click();
    await heading().waitFor({ state: 'hidden' });
    await openDrawer();
    check(await input().inputValue() === raw, 'drawer loses the raw input');
    await search('', [names[0]]);
    return { rawInputPreserved: true, selectedStatusPreserved: true };
  });

  return {
    results, pageErrors,
    passed: results.filter((result) => result.passed).length,
    failed: results.filter((result) => !result.passed).length,
    actualAppProofDrawer: true,
    componentsOrReactStateReplaced: false,
    syntheticRecordsThroughActualStorage: true,
    storageSha256,
    realWalletRPCSigningOrPayment: false,
    forbiddenCalls,
  };
}
