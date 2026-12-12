# Directory network filter reset regression

Run the unchanged callback against the actual App with `@playwright/cli@0.1.25`:

```sh
npm ci
npm run dev -- --host 127.0.0.1 --port 5248 --strictPort
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=directory-reset open about:blank --browser chrome
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=directory-reset run-code --filename tests/browser/directory-network-reset.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=directory-reset close
```

Original main passes the initial All-network and local-query reset controls, but fails five cases: empty-state global-network reset, network-only reset visibility, combined network/query/category reset, keyboard reset, and filtering again after recovery. The fixed App must pass all seven in development and after `npm run build` with the actual production preview on port 5248. Default assertions/timeouts remain 5 seconds.

Only HTTP transport is isolated to two synthetic testnet directory entries and other origins are blocked. Components, CSS, React state and the actual top network buttons are unchanged in the fixture. Auto-refresh is switched Off through the actual existing select. Every case preserves raw localStorage; no real user data, wallet, RPC, signing, payment, import/export or clipboard operation is used. This checks filter reset semantics, not service availability or payment readiness. Chromium is the executed engine; no physical assistive-device or cross-engine verification is claimed.
