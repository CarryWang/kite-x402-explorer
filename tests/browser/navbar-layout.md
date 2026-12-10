# Navbar narrow-screen regression

The actual App is loaded directly at each target viewport: 320, 375, 480, 768,
1024 and 1440px. Every existing brand/navigation/network/proof control must remain
inside the header before interaction and after real keyboard navigation and network
filtering. The seven-case callback also preserves the desktop proof drawer flow.
It does not enter at desktop width and resize around inaccessible mobile controls.

Baseline: 3 pass / 4 actual header-overflow failures (320/375/480/768px; scrollWidth
909px). The fix preserves handlers, inline styles and the original layout above
1000px. Network filtering is checked against actual rendered testnet/mainnet cards;
navigation is checked against real App views, including the official-directory
playground boundary. No diagnostic execution, signing or payment button is used.

Only directory/health HTTP data and external-network isolation are mocked. The
Navbar, CSS and React state remain real. No wallet/RPC/facilitator/payment calls,
real clipboard, payment acceptance, full accessibility audit or unrelated page
layout repair is claimed. No dependencies change.

Run `npm ci`, `npm test`, `npm run build`, then start the real development server:

```sh
npm run dev -- --host 127.0.0.1 --port 5225 --strictPort
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=navbar-layout open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=navbar-layout run-code --filename tests/browser/navbar-layout.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=navbar-layout close
```

Stop development, serve the actual production dist on 127.0.0.1:5225 and replay
the same callback. Close browsers and stop servers afterward. Native 1024/1440px
control bounds and typography are compared to baseline; per-run bounds remain
available without claiming identical cross-platform pixels.
