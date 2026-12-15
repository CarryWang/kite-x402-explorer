# Reference flow diagram scrolling regression

The actual Architecture & Docs view contains an aligned, preformatted x402
reference flow. Its containing div has visible overflow, while the page hides
horizontal overflow. At 320px the main area is 320px wide but its scrollWidth is
716px; the diagram's right side is clipped. The same problem affects 360, 375
and 480px, and even at 768px the small remaining overflow has no local scrollbar.

Give only the existing diagram container overflow-x:auto, a region name and a
keyboard tab stop. Keep every diagram character, explanatory boundary, other
Docs markup/style, navigation, directory and payment behavior unchanged.
No shared stylesheet, dependency or public interface changes.

The same seven-case docs-layout.mjs callback runs against the real App: a full
text/simulation-boundary control, a 1440px geometry control, then five narrow
widths. Original main passes the two controls and fails five scrolling cases.
Each fixed narrow case checks main containment, named focusable local scrolling,
native ArrowRight scrolling, unchanged full text, and ability to reveal the final
character at the scroll limit. The fixture waits for native scrollend before
changing widths, so an unfinished ArrowRight animation cannot affect the next
geometry snapshot; the five-second timeout and assertions are unchanged. This is not a complete mobile-page or physical
screen-reader/touch-device audit. The old narrow-header issue has its own PR;
the fixture enters Docs at desktop width before resizing the actual view.

Run npm ci, npm test and npm run build. With Vite development or built production
preview on 127.0.0.1:5242, replay the same callback:

```sh
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=docs-layout open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=docs-layout run-code --filename tests/browser/docs-layout.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=docs-layout close
```

Create output/playwright before replay for 320px/1440px screenshots. Stop the
server and close the browser afterwards. Only HTTP transport is isolated: the
fixture returns an empty official directory, blocks other origins, and does not
replace App/components/CSS/React state. No examples, diagnostics, wallet, signing,
RPC, clipboard or payment actions are executed. This flow remains documentation
of a possible integration, not evidence of on-chain execution.
