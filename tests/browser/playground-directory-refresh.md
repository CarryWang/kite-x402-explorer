# Playground follows refreshed directory snapshots

The App's periodic directory refresh updated its service list and open details,
but retained an old Playground target object. After a same-source refresh, a
changed price stayed old, a removed endpoint remained selectable, and removing a
selected service could show Alpha in the service selector alongside Beta's old
endpoints. This is a demo UI snapshot problem, not proof of a payment bypass or
settlement. Related #234 handles obsolete asynchronous completions; #290 handles
the separate details-dialog endpoint instance.

`playground-directory-refresh.mjs` runs seven cases against the actual App and
components. HTTP directory/health responses and the browser clock are fixtures.
No module, component, React state or wallet component is replaced. The original
implementation passes the ordinary/equivalent/metadata-only controls and fails
four assertions: updated prices, removed endpoints, removed services and an
explicit details endpoint's updated price.

The existing `npm run build` plus `npm run test:e2e` production workflow also
runs this callback through `tests/e2e/playground-directory-refresh.spec.ts`,
retaining the original three browser tests and their timeouts.

Start the development server (`npm run dev -- --host 127.0.0.1`) and call the
fixture from an isolated Playwright context:

```js
import { chromium } from '@playwright/test';
import { runPlaygroundDirectoryRefresh } from './tests/browser/playground-directory-refresh.mjs';

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const result = await runPlaygroundDirectoryRefresh(await context.newPage(), 'http://127.0.0.1:5173');
  console.log(JSON.stringify(result));
  if (result.failed || result.pageErrors.length || result.forbiddenCalls) process.exitCode = 1;
  await context.close();
} finally {
  await browser.close();
}
```

The same callback can run against `npm run build` plus `npm exec vite preview`,
using the preview origin. Install the matching Playwright Chromium first. The
fixture keeps the existing five-second operation bounds and advances only the
browser's directory-poll clock; it does not wait for a real minute. Reports
contain only synthetic manifest selections, prices and test outcomes. The
unchanged wallet component may initialize an ephemeral sandbox identity in the
isolated context. The fixture never reads/exports that key or clicks wallet,
probe, signing or payment controls. It blocks external APIs and RPC; the mocked
health response is unavailable, not fabricated health evidence. No on-chain
settlement, physical device or assistive-technology result is claimed.
