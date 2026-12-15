// Playwright CLI callback; requires only a local Vite server at port 5189.
// 所有API和钱包组件边界均为夹具；真实Playground、签名封装和持久化路径仍执行。
async (page) => {
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(10000);
  // 切换用例移除页面路由期间，迟到请求也不能落到本地真实后端。
  await page.context().route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === 'http://127.0.0.1:5189' && !url.pathname.startsWith('/api/')
      ? route.continue()
      : route.abort();
  });
  await page.addInitScript(() => {
    localStorage.clear();
    sessionStorage.clear();
    // 即使模块路由不匹配，也不能让真实钱包组件创建密钥。
    sessionStorage.setItem('kite_sandbox_pk', '0xfixture-only');
    window.__flowSafety = { keyGenerationAttempts: 0, accountCalls: 0 };
    window.__flowSign = { started: 0, hold: false };
    window.__directoryIntervals = [];
    const original = window.setInterval;
    window.setInterval = (callback, ms, ...args) => {
      if (ms === 60000)
        window.__directoryIntervals.push(() => callback(...args));
      return original(callback, ms, ...args);
    };
  });
  const makeService = (name, recipient) => ({
    schema: 1,
    name,
    display_name: name,
    description: 'Local flow regression fixture',
    maintainer: { github: 'fixture' },
    status: 'testnet',
    network: 'eip155:2368',
    pay_to: '0x' + recipient.repeat(40),
    base_url: 'https://' + name + '.example',
    upstream: { name: 'Fixture', url: 'https://fixture.example' },
    categories: ['other'],
    endpoints: ['a', 'b'].map((path) => ({
      method: 'GET',
      path: '/v1/' + path,
      summary: 'Fixture endpoint ' + path,
      example_request: {}, price_usd: '0.001',
    })),
  });
  const makeGate = () => {
    let release, start;
    return {
      promise: new Promise((resolve) => {
        release = resolve;
      }),
      started: new Promise((resolve) => {
        start = resolve;
      }),
      release: () => release(),
      start: () => start(),
    };
  };
  const bounded = async (promise) => {
    let timer;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Fixture request did not start')),
            5000,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
  const frames = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          let n = 0;
          const next = () =>
            ++n === 4 ? resolve() : requestAnimationFrame(next);
          requestAnimationFrame(next);
        }),
    );
  const initial = () =>
    page.getByRole('button', { name: /^(1\. Send Call|Calling\.\.\.)/ });
  const sign = () =>
    page.getByRole('button', {
      name: /^(2\. Sign Authorization|Signing\.\.\.)/,
    });
  const execute = () =>
    page.getByRole('button', {
      name: /^(3\. Settle & Execute|Settling\.\.\.|Settled)/,
    });
  const proofs = () =>
    page.evaluate(() =>
      JSON.parse(localStorage.getItem('kite_x402_proof_records_v1') || '[]'),
    );
  const read = async () => ({
    initialEnabled: await initial().isEnabled(),
    signEnabled: await sign().isEnabled(),
    executeEnabled: await execute().isEnabled(),
    calling: (await initial().innerText()) === 'Calling...',
    staleBody:
      (await page
        .getByText('old-request-completion', { exact: false })
        .count()) > 0,
    errorShown:
      (await page.getByText(/HTTP (400|502) Error/, { exact: true }).count()) >
      0,
    quoteShown:
      (await page
        .getByText('PARSED 402 PAYMENT-REQUIRED HEADER', { exact: true })
        .count()) > 0,
    endpoint: await page.getByRole('combobox').nth(1).inputValue(),
  });
  const clean = (result) =>
    result.initialEnabled &&
    !result.signEnabled &&
    !result.executeEnabled &&
    !result.staleBody &&
    !result.errorShown &&
    !result.quoteShown;
  const setup = async (mode) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    const state = {
      services: [
        makeService('flow-fixture-a', '2'),
        makeService('flow-fixture-b', '3'),
      ],
      quote: makeGate(),
      paid: makeGate(),
      quotes: 0,
      payments: 0,
      mode,
    };
    const wallet = `const value='0x'+'01'.repeat(32)+'02'.repeat(32)+'1b';
      const signer={type:'sandbox',address:'0x'+'11'.repeat(20),signTypedData:async()=>{
        window.__flowSign.started++;
        if(window.__flowSign.hold)return await new Promise(resolve=>{window.__flowSign.release=()=>resolve(value);});
        return value;
      }};
      export function WalletConnector({onSignerReady}){queueMicrotask(()=>onSignerReady(signer));return null;}`;
    await page.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== 'http://127.0.0.1:5189') return route.abort();
      if (url.pathname.endsWith('/viem_accounts.js'))
        return route.fulfill({
          contentType: 'text/javascript',
          body: "export function generatePrivateKey(){window.__flowSafety.keyGenerationAttempts++;throw new Error('Key generation forbidden by fixture');} export function privateKeyToAccount(){window.__flowSafety.accountCalls++;throw new Error('Account access forbidden by fixture');}",
        });
      if (url.pathname === '/src/components/playground/WalletConnector.tsx')
        return route.fulfill({ contentType: 'text/javascript', body: wallet });
      if (url.pathname === '/api/services')
        return route.fulfill({
          json: { services: state.services, registry: { source: 'demo' } },
        });
      if (url.pathname.startsWith('/api/probe/'))
        return route.fulfill({
          status: 503,
          json: { error: 'fixture unavailable' },
        });
      if (url.pathname.startsWith('/api/mock-x402/')) {
        const service = state.services.find((s) =>
          url.pathname.startsWith('/api/mock-x402/' + s.name + '/'),
        );
        if (!service) throw new Error('Unknown fixture target');
        if (route.request().headers()['payment-signature']) {
          state.payments++;
          if (mode.startsWith('paid_')) {
            state.paid.start();
            await state.paid.promise;
          }
          return route.fulfill({
            json: {
              result: 'old-request-completion',
              settlement: { settledOnChain: false, simulated: true },
            },
          });
        }
        state.quotes++;
        if (
          ((mode.startsWith('quote_') || mode === 'catalog_changed_quote') &&
            state.quotes === 1) ||
          (mode === 'paid_old_vs_new_loading' && state.quotes === 2)
        ) {
          state.quote.start();
          await state.quote.promise;
        }
        const challenge = {
          x402Version: 2,
          accepts: [
            {
              scheme: 'exact',
              network: service.network,
              asset: '0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A',
              amount: '1000000000000000',
              payTo: service.pay_to,
              maxTimeoutSeconds: 60,
              extra: { name: 'pieUSD', version: '1' },
            },
          ],
        };
        const header = await page.evaluate(
          (value) => btoa(JSON.stringify(value)),
          challenge,
        );
        return route.fulfill({
          status: 402,
          headers: { 'PAYMENT-REQUIRED': header },
          json: { fixture: 'quote' },
        });
      }
      if (url.pathname.startsWith('/api/')) return route.abort();
      return route.continue();
    });
    await page.goto('http://127.0.0.1:5189/');
    await page
      .getByRole('heading', { name: 'flow-fixture-a', exact: true })
      .waitFor();
    await page
      .getByRole('button', { name: 'x402 Playground', exact: true })
      .click();
    await initial().waitFor();
    await frames();
    return state;
  };
  const quoteReady = async () => {
    await initial().click();
    await sign().waitFor();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('button')].some(
        (b) => b.textContent.includes('2. Sign Authorization') && !b.disabled,
      ),
    );
  };
  const signedReady = async () => {
    await quoteReady();
    await sign().click();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('button')].some(
        (b) => b.textContent.includes('3. Settle & Execute') && !b.disabled,
      ),
    );
  };
  const refreshDirectory = async () => {
    const changed = page.waitForResponse(
      (reply) => new URL(reply.url()).pathname === '/api/services',
    );
    await page.evaluate(() =>
      window.__directoryIntervals.forEach((fn) => fn()),
    );
    await changed;
    await frames();
    await frames();
  };
  const modes = [
    'quote_reset',
    'quote_service',
    'quote_endpoint',
    'sign_reset',
    'paid_reset',
    'paid_service',
    'paid_unmount',
    'paid_old_vs_new_loading',
    'timer_upstream-502',
    'timer_expired-sig',
    'happy',
    'catalog_same',
    'catalog_changed_quote',
  ];
  const results = [];
  for (const mode of modes) {
    let state;
    try {
      state = await setup(mode);
      if (results.length === 0)
        console.log(
          'FLOW_INITIAL_SNAPSHOT ' +
            (await page.locator('body').ariaSnapshot()),
        );
      let passed = false,
        observed;
      if (mode.startsWith('quote_') || mode === 'catalog_changed_quote') {
        await initial().click();
        await bounded(state.quote.started);
        if (mode === 'quote_service')
          await page
            .getByRole('combobox')
            .nth(0)
            .selectOption('flow-fixture-b');
        else if (mode === 'quote_endpoint')
          await page.getByRole('combobox').nth(1).selectOption('GET /v1/b');
        else if (mode === 'catalog_changed_quote') {
          state.services[0] = {
            ...state.services[0],
            pay_to: '0x' + '4'.repeat(40),
          };
          await refreshDirectory();
        } else
          await page
            .getByRole('button', { name: 'Reset Flow', exact: true })
            .click();
        const done = page.waitForResponse((reply) =>
          new URL(reply.url()).pathname.startsWith('/api/mock-x402/'),
        );
        state.quote.release();
        await done;
        await frames();
        observed = await read();
        passed = clean(observed) && state.payments === 0;
      } else if (mode === 'sign_reset') {
        await quoteReady();
        await page.evaluate(() => {
          window.__flowSign.hold = true;
        });
        await sign().click();
        await page.waitForFunction(() => window.__flowSign.started === 1);
        await page
          .getByRole('button', { name: 'Reset Flow', exact: true })
          .click();
        await page.evaluate(() => window.__flowSign.release());
        await frames();
        observed = await read();
        passed = clean(observed) && state.payments === 0;
      } else if (mode.startsWith('paid_')) {
        await signedReady();
        await execute().click();
        await bounded(state.paid.started);
        if (mode === 'paid_service')
          await page
            .getByRole('combobox')
            .nth(0)
            .selectOption('flow-fixture-b');
        else if (mode === 'paid_unmount')
          await page
            .getByRole('button', { name: 'Services Directory', exact: true })
            .click();
        else
          await page
            .getByRole('button', { name: 'Reset Flow', exact: true })
            .click();
        let newRequestStarted = true;
        if (mode === 'paid_old_vs_new_loading') {
          newRequestStarted = await initial().isEnabled();
          if (newRequestStarted) {
            await initial().click();
            await bounded(state.quote.started);
          }
        }
        state.paid.release();
        await page.waitForFunction(
          () =>
            JSON.parse(
              localStorage.getItem('kite_x402_proof_records_v1') || '[]',
            ).length === 1,
        );
        await frames();
        if (mode === 'paid_unmount') {
          await page
            .getByRole('button', { name: 'x402 Playground', exact: true })
            .click();
          await frames();
        }
        observed = await read();
        const saved = await proofs();
        const audit =
          saved.length === 1 &&
          saved[0].serviceName === 'flow-fixture-a' &&
          saved[0].status === 'simulated';
        passed =
          audit &&
          (mode === 'paid_old_vs_new_loading'
            ? newRequestStarted && observed.calling && !observed.staleBody
            : clean(observed));
        observed.newRequestStarted = newRequestStarted;
        observed.savedOriginalAttempt = audit;
        if (mode === 'paid_old_vs_new_loading' && newRequestStarted) {
          const completed = page.waitForResponse((reply) =>
            new URL(reply.url()).pathname.startsWith('/api/mock-x402/'),
          );
          state.quote.release();
          await completed;
          await frames();
          observed.newFlowResumed = await sign().isEnabled();
          passed = passed && observed.newFlowResumed;
        }
      } else if (mode.startsWith('timer_')) {
        await signedReady();
        await page.getByRole('combobox').nth(2).selectOption(mode.slice(6));
        await execute().click();
        await page
          .getByRole('button', { name: 'Reset Flow', exact: true })
          .click();
        await page.waitForFunction(
          () =>
            JSON.parse(
              localStorage.getItem('kite_x402_proof_records_v1') || '[]',
            ).length === 1,
        );
        await frames();
        observed = await read();
        const saved = await proofs();
        passed =
          clean(observed) &&
          saved[0].serviceName === 'flow-fixture-a' &&
          saved[0].status ===
            (mode === 'timer_upstream-502' ? 'aborted_502' : 'expired_sig');
        observed.savedOriginalAttempt = saved.length === 1;
      } else if (mode === 'catalog_same') {
        await page.getByRole('combobox').nth(1).selectOption('GET /v1/b');
        await quoteReady();
        await refreshDirectory();
        observed = await read();
        passed =
          observed.endpoint === 'GET /v1/b' &&
          observed.signEnabled &&
          observed.quoteShown;
      } else {
        await signedReady();
        await execute().click();
        await page.waitForFunction(
          () =>
            JSON.parse(
              localStorage.getItem('kite_x402_proof_records_v1') || '[]',
            ).length === 1,
        );
        await frames();
        const completed = (await read()).staleBody;
        await page
          .getByRole('button', { name: 'Reset Flow', exact: true })
          .click();
        await frames();
        observed = await read();
        passed = completed && clean(observed) && (await proofs()).length === 1;
      }
      const safety = await page.evaluate(() => window.__flowSafety);
      passed =
        passed &&
        safety.keyGenerationAttempts === 0 &&
        safety.accountCalls === 0;
      results.push({ name: mode, passed, observed, safety });
    } catch (error) {
      results.push({ name: mode, passed: false, error: String(error) });
    } finally {
      state?.quote.release();
      state?.paid.release();
    }
  }
  const failed = results.filter((r) => !r.passed).map((r) => r.name);
  return {
    passed: failed.length === 0,
    total: results.length,
    failed,
    results,
  };
}
