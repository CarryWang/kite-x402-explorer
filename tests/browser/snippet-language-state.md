# Code snippet language selection regression

The real service-detail code generator has eight native language/example buttons.
Visual styling follows the selected language, but the original component does
not expose its selected state to accessibility APIs. Add `aria-pressed` to all
eight choices, true only for the active language. Native Tab, Enter and Space,
focus, DOM structure, styles and all existing handlers remain unchanged.

The seven-case `snippet-language-state.mjs` callback uses the real App directory
and detail modal at 1440px. Its original-behavior control verifies eight distinct
code hashes and their complete copy transfers. Six selected-state cases fail
on original main. The identical callback checks initial cURL, all eight clicks,
Enter/Space with retained focus, reselection, copying, and closing/reopening
details to reset cURL. Every language must expose true/false state and exactly
one must be true. The separate copy button is not a language choice.

Production changes are eight pressed attributes and one Chinese boundary comment.
Code generation, HTTP targets, copy state/timers, event handlers, structure,
styles and dependencies preserve their original bytes. The scope is separate
from #271 narrow-selector wrapping, #83 copy progress, #108 runnable Agent Tool
examples and #286 primary-page navigation. No new tablist keyboard pattern or
detail-modal focus handling is introduced.

Run `npm ci`, `npm test` and `npm run build`. Allow initial Vite compilation to
finish before replay; callback timeouts remain five seconds.

```sh
npm run dev -- --host 127.0.0.1 --port 5236 --strictPort
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=snippet-language-state open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=snippet-language-state run-code --filename tests/browser/snippet-language-state.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=snippet-language-state close
```

Replay the same callback against actual production preview on port 5236; close
browsers and stop servers afterward. Only directory HTTP and clipboard transport
are mocked, with external requests blocked. Components/CSS/React state are real.
No generated example executes and no wallet, signing, RPC or payment runs.
Checks cover Chromium DOM semantics and copy payloads, not a physical clipboard,
screen-reader-device audit, other engines or exhaustive accessibility compliance.
