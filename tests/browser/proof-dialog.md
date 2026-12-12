# Proof Logs keyboard interaction regression

Proof Logs is a persistent App drawer that reads reported records from the
actual storage adapter. The old overlay has no named modal, leaves keyboard
focus in background controls, does not close on Escape, and has an unnamed
Close icon. This issue is independent of the service-detail and builder-guide
dialogs: their existing PRs do not modify this drawer's lifecycle.

Use the same native-dialog pattern already reviewed for the other app dialogs:
show on open, close before the existing callback so native opener-focus restore
still has an attached element, and clean up for StrictMode. Cycle visible
first/last controls, including the real search input and status select, while
leaving modified browser shortcuts alone. Hidden file input is excluded. Name
the dialog from its existing title and name Close. Scoped open/backdrop CSS
retains the original overlay and side-panel layout. Search, filter persistence,
record expansion, logging, subscriptions, import/export/copy/delete handlers,
receipt semantics, storage and dependencies are unchanged.

The identical eight-case proof-dialog.mjs callback opens the actual App from
its real Proofs button. Original main passes two content/pointer controls and
fails six keyboard/focus cases. Controls retain the three synthetic reported
records, exact search, inside/backdrop clicks and search across close/reopen.
The remaining cases cover the named native modal and initial focus, both Tab
directions, background focus isolation, Escape/opener restoration from a text
field, and named keyboard Close with repeat-open focus restoration. Every case,
including a failing one, must retain byte-identical raw stored records.

Run npm ci, npm test and npm run build. With actual Vite development or built
production preview on 127.0.0.1:5244, replay:

```sh
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=proof-dialog open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=proof-dialog run-code --filename tests/browser/proof-dialog.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=proof-dialog close
```

Stop the server afterwards. HTTP transport is isolated to an empty official
directory and other origins are blocked. The three browser-local records are
synthetic simulated/expired/aborted cases; none claims a real settlement or
contains an authorization. Components, CSS and React state are not replaced.
No import, export, deletion, clipboard, wallet, RPC, signing or payment operation
is invoked. This is Chromium interaction regression, not certification for all
browsers, physical assistive devices or every accessibility requirement.
