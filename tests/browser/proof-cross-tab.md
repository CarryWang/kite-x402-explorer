# Proof log cross-tab subscription regression

The App badge and open Proof Logs drawer subscribe to the same storage adapter.
Local save/delete/import/clear calls notify them, but native localStorage events
from another same-origin tab are not observed. Existing mounted views retain old
counts and records after another tab appends, removes or clears them.

Install one window storage listener while subscribers exist and remove it after
the last unsubscribe. Filter the proof key (including clear's null key) and the
actual localStorage area. Re-read through getStoredProofs rather than trusting
queued event.newValue. This preserves validation, malformed-data recovery and
record caps, and never writes during event handling. Keep all same-page mutation,
subscriber notification, import ordering, persistence and receipt-status code
unchanged. No public signatures or dependencies change.

Six focused unit cases cover same-page notification, once-per-subscriber current
snapshots despite stale event payloads, remove/clear, unrelated keys/storage,
shared listener cleanup/resubscription, and existing validation/JSON recovery.
The same file on original main passes two controls and fails four new behaviors.

The same seven-case real-App browser callback uses an observing App and a second
plain same-origin fixture page. Native browser storage operations produce real
cross-page events; the observer is not reloaded during each change. Original main
passes three controls (initial reported record, same-tab single-record deletion,
unrelated key/sessionStorage) and fails four cases (append, removeItem, clear and
valid-record filtering after a peer change). Every case verifies that the actual
stored bytes are exactly what the test's controlled writer requested. The
initial clear-confirm observer run was incomplete because the CLI surfaced its
modal; it is archived separately and not counted as a product result. The final
same-tab control uses actual single-record Delete with no confirmation dialog;
five-second timeouts and cross-page business assertions remain unchanged.

Run npm ci, npm test and npm run build. Start actual Vite development or built
production preview on127.0.0.1:5246, then replay:

```sh
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=proof-cross-tab open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=proof-cross-tab run-code --filename tests/browser/proof-cross-tab.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=proof-cross-tab close
```

The callback closes its writer page; close the browser and stop servers too.
Only transport is isolated to an empty official directory and a plain writer
document; components, CSS and React state are real. The two records are synthetic
simulated local data; single-record deletion touches only this disposable data.
No real user data, import/export/clipboard, wallet, RPC, signing or payment is
used. Stored/reported records do not imply chain verification. Other engines,
distributed ledgers and lost-update resolution between simultaneous writers
remain outside this subscription fix.
