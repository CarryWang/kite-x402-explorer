# Primary navigation current-view regression

The real App renders five primary navigation buttons. Visual active styling
already follows the selected view, but the original Navbar does not expose the
current view to accessibility APIs. Add `aria-current="page"` only to the current
primary view and omit the attribute from its four siblings. These remain native
buttons for switching application pages; this change adds no tablist or new
keyboard interaction pattern.

The seven-case `nav-current.mjs` callback preserves the actual Navbar, App, CSS
and React state at 1440px. A normal rendered-content switching control passes
on the original main; six current-view cases fail. The same callback checks the
initial directory, all five transitions, Enter and Space activation, reselecting
the current view, real network filtering and opening/closing the proof drawer.
Every check requires exactly one current primary page matching visual state.

This scope is distinct from the brand return keyboard control (#265), narrow
header layout (#277), directory filter names and pressed states (#269), and
view-change scroll (#284). Their production files/behavior are preserved.
No layout, callback, focus behavior, network-filter state or dependency changes.
The browser verifies DOM accessibility semantics, not a screen-reader device
audit or exhaustive accessibility conformance. Only Chromium is exercised.

Run `npm ci`, `npm test` and `npm run build`, then start the real App locally:

```sh
npm run dev -- --host 127.0.0.1 --port 5234 --strictPort
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=nav-current open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=nav-current run-code --filename tests/browser/nav-current.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=nav-current close
```

Allow initial Vite compilation to finish before replaying; case timeouts remain
five seconds. Replay the identical callback against actual production preview
on port 5234. Stop servers and close the browser afterward. The callback uses
synthetic directory HTTP fixtures and blocks external network access. No wallet
connection, diagnostic execution, RPC, signing or payment is performed.
