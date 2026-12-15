// Playwright CLI callback; Vite127.0.0.1:5191, actual diagnostic UI/report with inert checks.
async (page) => {
  page.setDefaultTimeout(5000);
  const origin = 'http://127.0.0.1:5191';
  const results = [];
  const pageErrors = [];
  let diagnosticModuleHits = 0;
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.context().route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === origin && !url.pathname.startsWith('/api/') ? route.continue() : route.abort();
  });
  await page.addInitScript(() => {
    window.__rerunFixture = { run: 0, hold: false, release: null, failFirstDomain: false, keyGenerations: 0, signatures: 0 };
    const original = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob) => {
      if (blob.type === 'application/json') window.__rerunReport = blob;
      return original(blob);
    };
  });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.endsWith('/viem_accounts.js')) return route.fulfill({
      contentType: 'text/javascript', body: `
        export function generatePrivateKey(){window.__rerunFixture.keyGenerations++;throw new Error('Key generation forbidden');}
        export function privateKeyToAccount(){window.__rerunFixture.signatures++;throw new Error('Real account adapter forbidden');}`,
    });
    if (url.pathname === '/src/main.tsx') return route.fulfill({ contentType: 'text/javascript', body: `
      import React from '/node_modules/.vite/deps/react.js';
      import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
      import {TestnetE2ESuite} from '/src/components/e2e/TestnetE2ESuite.tsx';
      ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(TestnetE2ESuite));`,
    });
    if (url.pathname === '/src/services/testnet-checks.ts') {
      diagnosticModuleHits++;
      // 仅替换诊断调用边界；真实组件状态、统计与下载序列化均执行。
      return route.fulfill({ contentType: 'text/javascript', body: `
        const f=()=>window.__rerunFixture;
        const result=(name,scope='live-readonly')=>({status:'passed',scope,output:name+'-run-'+f().run});
        export async function checkRpc(){f().run++;if(f().hold)await new Promise(resolve=>{f().release=resolve});return result('rpc');}
        export async function checkDomain(){if(f().failFirstDomain&&f().run===1)throw new Error('Previous-run fixture failure');return result('domain');}
        export async function checkFacilitator(){return result('facilitator');}
        export async function checkOfflineSignature(){return result('offline','offline');}
        export function checkZeroDeduction(){return {status:'blocked',scope:'not-run',output:'blocked-run-'+f().run};}` });
    }
    if (url.pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });
  const ready = () => page.getByRole('button', { name: 'Run All E2E Tests', exact: true }).waitFor();
  const start = () => page.getByRole('button', { name: 'Run All E2E Tests', exact: true }).click();
  const setup = async (failFirstDomain) => {
    await page.goto(origin);
    await page.getByRole('heading', { name: 'Kite Testnet Diagnostic Suite', exact: true }).waitFor();
    await ready();
    await page.evaluate((value) => { window.__rerunFixture.failFirstDomain = value; }, failFirstDomain);
  };
  const report = async () => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download Report', exact: true }).click();
    await download;
    return page.evaluate(async () => JSON.parse(await window.__rerunReport.text()));
  };
  const inspectPending = async () => {
    const value = await report();
    const future = value.results.slice(1);
    return { value, clean: value.settlementVerified === false && value.results[0].status === 'running' &&
      future.every((test) => test.status === 'idle') && value.results.every((test) =>
        ['scope', 'durationMs', 'output', 'error'].every((field) => !(field in test))) &&
      await page.getByText('0/5 Passed', { exact: true }).count() === 1 };
  };
  const holdRerun = async () => {
    await page.evaluate(() => { window.__rerunFixture.hold = true; });
    await start();
    await page.waitForFunction(() => typeof window.__rerunFixture.release === 'function');
  };
  const resume = async () => {
    await page.evaluate(() => {
      const f = window.__rerunFixture;
      f.hold = false;
      f.release();
      f.release = null;
    });
    await ready();
  };
  await setup(false);
  const initial = await report();
  results.push({ name: 'fresh suite exports idle results without claiming settlement', passed:
    initial.settlementVerified === false && initial.results.length === 5 && initial.results.every((test) => test.status === 'idle') });
  await start();
  await ready();
  const first = await report();
  if (first.results.filter((test) => test.status === 'passed').length !== 4) throw new Error('First fixture run did not finish');
  await holdRerun();
  const pending = await inspectPending();
  results.push({ name: 'rerun clears completed evidence while the first new check is pending', passed: pending.clean,
    statuses: pending.value.results.map((test) => test.status) });
  await resume();
  const completed = await report();
  results.push({ name: 'completed rerun preserves current scopes and blocked payment evidence', passed:
    completed.settlementVerified === false && completed.results.filter((test) => test.status === 'passed').length === 4 &&
    completed.results[3].scope === 'offline' && completed.results[4].status === 'blocked' &&
    completed.results.every((test) => test.output.endsWith('-run-2')) });
  await setup(true);
  await start();
  await ready();
  const failed = await report();
  if (!failed.results[1].error?.includes('Previous-run fixture failure')) throw new Error('Failure fixture did not execute');
  await holdRerun();
  const retry = await inspectPending();
  results.push({ name: 'rerun clears old failures and blocked output from the current report', passed: retry.clean,
    statuses: retry.value.results.map((test) => test.status) });
  await resume();
  if (diagnosticModuleHits < 2 || pageErrors.length) throw new Error('Fixture/module failure: ' + pageErrors.join('; '));
  const safety = await page.evaluate(() => ({ keyGenerations: window.__rerunFixture.keyGenerations, signatures: window.__rerunFixture.signatures }));
  return { total: results.length, passed: results.every((test) => test.passed),
    failed: results.filter((test) => !test.passed).map((test) => test.name), results, safety, diagnosticModuleHits };
}
