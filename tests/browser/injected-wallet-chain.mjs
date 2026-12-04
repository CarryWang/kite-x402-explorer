// Playwright CLI callback; local Vite at127.0.0.1:5190, no real wallet or keys.
async (page) => {
  page.setDefaultTimeout(5000);
  const origin = 'http://127.0.0.1:5190';
  const results = [];
  let adapterHits = 0;
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(String(error)));
  await page.context().route('**/*', (route) => {
    const url = new URL(route.request().url());
    return url.origin === origin && !url.pathname.startsWith('/api/') ? route.continue() : route.abort();
  });
  await page.addInitScript(() => {
    sessionStorage.clear();
    // 非密钥占位符阻止意外执行真实密钥生成；账户适配器必须被下面的路由替换。
    sessionStorage.setItem('kite_sandbox_pk', '0xfixture-only');
    window.__walletFixture = {
      mode: 'success', chain: '0x940', address: '0x' + '22'.repeat(20),
      published: [], requests: [], keyGenerations: 0, signatures: 0, unexpected: [],
    };
    const f = window.__walletFixture;
    f.onSignerReady = (signer) => f.published.push({ type: signer?.type, address: signer?.address });
    window.ethereum = { request: async ({ method }) => {
      f.requests.push(method);
      if (method === 'eth_requestAccounts') return [f.address];
      if (method === 'wallet_switchEthereumChain') {
        if (f.mode === 'reject') throw Object.assign(new Error('Fixture switch refused'), { code: 4001 });
        return null;
      }
      if (method === 'eth_chainId') {
        if (f.mode === 'chain-error') throw Object.assign(new Error('Fixture chain read refused'), { code: 4001 });
        return f.chain;
      }
      f.unexpected.push(method);
      throw new Error('Unexpected fixture wallet method: ' + method);
    } };
  });
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.endsWith('/viem_accounts.js')) {
      adapterHits++;
      return route.fulfill({ contentType: 'text/javascript', body: `
        export function generatePrivateKey(){window.__walletFixture.keyGenerations++;throw new Error('Key generation forbidden');}
        export function privateKeyToAccount(value){
          if(value!=='0xfixture-only')throw new Error('Unexpected fixture account input');
          return {address:'0x'+'11'.repeat(20),signTypedData:async()=>{window.__walletFixture.signatures++;throw new Error('Signing forbidden');}};
        }` });
    }
    if (url.pathname === '/src/main.tsx') return route.fulfill({ contentType: 'text/javascript', body: `
      import React from '/node_modules/.vite/deps/react.js';
      import ReactDOM from '/node_modules/.vite/deps/react-dom_client.js';
      import {WalletConnector} from '/src/components/playground/WalletConnector.tsx';
      const f=window.__walletFixture;
      const params=new URLSearchParams(location.search);
      ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(WalletConnector,{
        targetNetwork:params.get('network')||'eip155:2368',
        allowInjected:params.get('allow')!=='false',onSignerReady:f.onSignerReady
      }));` });
    if (url.pathname.startsWith('/api/')) return route.abort();
    return route.continue();
  });
  const frames = () => page.evaluate(() => new Promise((resolve) => {
    let count = 0;
    const step = () => ++count === 6 ? resolve() : requestAnimationFrame(step);
    requestAnimationFrame(step);
  }));
  const setup = async (mode, network = 'eip155:2368', chain = '0x940', allow = true) => {
    await page.goto(origin + '/?network=' + encodeURIComponent(network) + '&allow=' + allow);
    await page.getByText('AI Agent Payer Wallet', { exact: true }).waitFor();
    await frames();
    await page.evaluate(({ mode, chain }) => Object.assign(window.__walletFixture, { mode, chain }), { mode, chain });
  };
  const connect = async () => {
    await page.getByRole('button', { name: 'Browser Wallet', exact: true }).click();
    await frames();
  };
  const inspect = async () => ({
    ...(await page.evaluate(() => {
      const f = window.__walletFixture;
      return { injected: f.published.filter((x) => x.type === 'injected'), requests: f.requests,
        safety: { keyGenerations: f.keyGenerations, signatures: f.signatures }, unexpected: f.unexpected };
    })),
    connected: (await page.getByText('CONNECTED WEB3 WALLET', { exact: true }).count()) > 0,
    originalAddressVisible: (await page.getByText('0x' + '22'.repeat(20), { exact: true }).count()) > 0,
  });
  const run = async (name, callback) => {
    try {
      const passed = await callback();
      const observation = await inspect();
      if (observation.unexpected.length || observation.safety.keyGenerations || observation.safety.signatures)
        throw new Error('Wallet fixture safety boundary violated');
      results.push({ name, passed, ...observation });
    } catch (error) {
      if (pageErrors.length) throw new Error('Harness page error: ' + pageErrors.join('; '));
      results.push({ name, passed: false, error: String(error), pageErrors: [...pageErrors] });
    }
  };
  for (const [name, mode, chain] of [
    ['refused chain switch keeps sandbox selected', 'reject', '0x940'],
    ['successful switch response with wrong chain does not publish injected signer', 'success', '0x1'],
    ['unavailable selected chain does not publish injected signer', 'chain-error', '0x940'],
  ]) await run(name, async () => {
    await setup(mode, 'eip155:2368', chain);
    await connect();
    const result = await inspect();
    return result.injected.length === 0 && !result.connected;
  });
  for (const [name, network, chain] of [
    ['verified testnet connection remains available', 'eip155:2368', '0x940'],
    ['verified mainnet connection remains available', 'eip155:2366', '0x93e'],
  ]) await run(name, async () => {
    await setup('success', network, chain);
    await connect();
    const result = await inspect();
    return result.injected.length === 1 && result.connected && result.originalAddressVisible;
  });
  await run('failed reconnect retains the previous connected address and signer', async () => {
    await setup('success');
    await connect();
    await page.evaluate(() => Object.assign(window.__walletFixture, { mode: 'reject', address: '0x' + '33'.repeat(20) }));
    await connect();
    const result = await inspect();
    return result.injected.length === 1 && result.connected && result.originalAddressVisible;
  });
  await run('disabled injected integration keeps the sandbox signer only', async () => {
    await setup('success', 'eip155:2368', '0x940', false);
    const result = await inspect();
    return result.injected.length === 0 && !result.connected && result.requests.length === 0 &&
      await page.getByRole('button', { name: 'Browser Wallet', exact: true }).count() === 0;
  });
  if (adapterHits === 0) throw new Error('Inert account adapter was not installed');
  return { total: results.length, passed: results.every((x) => x.passed),
    failed: results.filter((x) => !x.passed).map((x) => x.name), adapterHits, results };
}
