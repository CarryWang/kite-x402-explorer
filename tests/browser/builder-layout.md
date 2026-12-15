# Manifest Builder narrow layout regression

The actual App/Builder is opened through its existing navigation before resizing.
Seven Chromium cases preserve complete YAML copying/presets and check all visible
editor controls at320/375/480/768/1024/1440px,before and after keyboard endpoint
addition and real controlled-field edits. Bounds are read before interaction and
after restoring the horizontal viewport origin. YAML must reflect the actual edits.
The code preview keeps its own intended horizontal scrolling;the form and its
actions must fit their content column. This does not repair mobile navigation.

Only schema-valid directory/health HTTP,external-network isolation and clipboard
transport are mocked. No components,CSS or React state are replaced. There is no
physical clipboard,wallet,signing,RPC,payment or GitHub-submission integration claim.

Run `npm ci`,`npm test`,`npm run build`,then the actual development server:

```sh
npm run dev -- --host 127.0.0.1 --port 5224 --strictPort
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=builder-layout open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=builder-layout run-code --filename tests/browser/builder-layout.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=builder-layout close
```

Stop development,serve the actual `dist` on127.0.0.1:5224,and replay the same callback
(for example `python -m http.server 5224 --bind 127.0.0.1 --directory dist`). Close
browsers and stop servers afterward. Other engines and a full accessibility audit
are outside this regression. Desktop/wide-layout comparisons retain raw measurements.

The same regression also bounds and wraps the preset toolbar: Linux fallback fonts exposed a remaining 6px toolbar overflow at 320px in the first implementation. The unchanged seven-case fixture must pass on both platforms; no assertion or viewport was removed.
