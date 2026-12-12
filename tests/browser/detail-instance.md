# Service-detail instance state regression

The App keeps a single `ServiceDetailModal` mounted while its `service` prop
changes through a manifest, null, and another manifest. The modal's selected
endpoint index survives these transitions. Choosing Alpha's second endpoint,
closing details, and opening Beta incorrectly selects Beta's second endpoint
with its price and code. A one-endpoint service falls back to its first content
but has no selected endpoint button.

Give the detail component a key bound to the selected service name, with separate
service/closed namespaces. Closing or changing service creates a fresh detail
instance; ordinary same-open endpoint changes, language changes and copy feedback
retain the instance. This is one App key plus a Chinese business-boundary comment.
All other App bytes, the detail component, styles, props/callbacks, HTTP targets,
code generation, payment and dependencies are unchanged. The key does not cancel
an existing asynchronous health probe or alter shared directory observations.

The identical seven-case `detail-instance.mjs` callback uses real App cards and
detail UI at 1440px. Original main passes first-open and same-open endpoint/
language/full-copy controls and fails five lifecycle cases: both cross-service
directions, same-service reopen, keyboard-open after another service and a
single-endpoint service's selected choice. It verifies the rendered code path,
listed price and selected endpoint together. No React state, App, components or
CSS are replaced. Existing #258 dialog focus, #230 observed health, #263 example
headers, #284 view scroll and #288 language states have separate scopes.

Run `npm ci`, `npm test` and `npm run build`. Start actual Vite locally and allow
initial dependency compilation to finish; callback timeouts remain five seconds.
The initial cold-navigation and endpoint-label observer diagnostics are retained
separately and are not accepted as product-failure or passing-control evidence.

```sh
npm run dev -- --host 127.0.0.1 --port 5240 --strictPort
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=detail-instance open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=detail-instance run-code --filename tests/browser/detail-instance.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=detail-instance close
```

Replay the identical callback against actual production preview on port 5240.
Close browsers and stop servers afterward. Only synthetic directory HTTP and
clipboard transport are mocked; external requests are blocked. Generated examples
are not executed. No diagnostic action, wallet, RPC, signing or payment runs.
No physical clipboard, other browsers, live service or complete accessibility
audit is claimed.
