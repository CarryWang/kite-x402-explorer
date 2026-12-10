# Submission guide keyboard regression

The actual App's Manifest Builder opens the service submission guide. The old overlay has no named dialog, permits Tab to enter the background, does not handle Escape, and loses the submit button's focus on dismissal. This change uses the browser's native modal dialog, matching the approach in the separate service-detail PR #258. An explicit first/last-control Tab cycle keeps keyboard operation continuous where the browser would otherwise move focus to its address bar; modified browser shortcuts remain untouched.

Eight Chromium cases cover the dialog's accessible name and initial close-button focus, forward/reverse Tab wrapping, Escape, the icon and footer close buttons, backdrop dismissal and repeated reopening, and an interior-click/content control. The same fixture on the original implementation passes only the content control and fails the seven keyboard/focus cases. Generated CLI/PR text and the prefilled GitHub link are hashed and retained. Card geometry at 1440px and 800px is compared after the existing hover transition finishes; application CSS is not overridden by the test.

Run the original gates and the browser callback:

```sh
npm ci
npm test
npm run build
npm run dev -- --host 127.0.0.1 --port 5227 --strictPort
```

In a separate shell:

```sh
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=submission-dialog open about:blank --browser chrome
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=submission-dialog run-code --filename tests/browser/submission-dialog.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=submission-dialog close
```

Expect eight passing cases, no page errors and zero forbidden wallet/clipboard calls. Stop development and replay the same callback against `npm run preview -- --host 127.0.0.1 --port 5227 --strictPort`. A screenshot is written under `output/playwright/`.

The test uses a disposable browser and synthetic HTTP directory data. Other external HTTP requests are blocked. Components, React state, generated scripts, YAML and submission templates run unchanged. The test does not copy anything, open GitHub, submit a form, probe a real service, sign or pay, or make any real RPC call. It does not claim an exhaustive accessibility audit, assistive-technology acceptance or coverage of other browser engines.

The keyboard fix is separate from schema submission rules (#80), clipboard results (#84), fork CLI instructions (#86), README generation (#222), and unchecked verification claims (#249). Their current heads are reviewed for patch compatibility; combined runtime behavior is not claimed.
