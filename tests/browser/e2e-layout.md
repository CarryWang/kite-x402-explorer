# Diagnostic grid responsive regression

At 320, 360 and 375px, the original real App diagnostic view retains two grid
columns. The 320px main area has scrollWidth 444px: the execution log panel lies
outside the content area. The same nine-case callback passes six controls and
fails those three narrow layout cases before the fix.

A local CSS class keeps the original 1.2fr/0.8fr desktop columns and stacks only
this grid below 641px. Its stylesheet is imported by the existing browser entry,
so direct component imports retain Node static-rendering compatibility. Diagnostic functions, report fields, scenario text, log
handlers, network configuration and shared styles are unchanged. PR242 owns the
separate diagnostic rerun-state issue. The existing narrow navigation problem
has its own PR; this callback enters the view at desktop width and measures main
content rather than claiming to fix the entire mobile page.

The real App callback checks all five idle scenarios, six viewport widths,
desktop proportions, narrow log placement, two actual JSON report downloads and
the Clear control. All statuses stay idle and settlementVerified remains false.
Only transport is isolated: an empty official directory, other API routes and
external origins are blocked. App/components/CSS/state are not replaced. The
callback never clicks Run All and makes no diagnostic, wallet, signing, RPC or
payment calls. No physical mobile-device or assistive-device acceptance is claimed.

Run npm ci, npm test and npm run build. Start Vite or production preview on
127.0.0.1:5250, create output/playwright, and replay the same callback:

```sh
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=e2e-layout open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=e2e-layout run-code --filename tests/browser/e2e-layout.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=e2e-layout close
```

Review all nine results, pageErrors, forbiddenCalls and the screenshots. Close the
browser and stop the local server when finished. These are offline layout and
idle-report assertions; they do not establish chain execution or settlement.
