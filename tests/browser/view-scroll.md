# View navigation scroll regression

The seven-case `view-scroll.mjs` callback loads the real App at desktop widths
1280, 1440 and 1920px and uses the sticky navigation buttons. After scrolling
Docs or Builder, changing views by click or Enter must show the destination at
scrollY=0 with its heading visible. Selecting the current view, opening and
closing proof logs, and filtering directory networks retain the reading position.
The identical callback has three passing controls and four actual navigation
failures on the original implementation. App, CSS and React state are not mocked.

The fix preserves the initial landing view's browser scroll policy. It adds no
URL routing, browser-history restoration, focus movement or per-view scroll cache.
Only directory/diagnostic HTTP data are synthetic; external requests are blocked.
No wallet connection, clipboard, RPC, signing, diagnostic execution or payment is
performed. Other browsers and exhaustive accessibility remain separate checks.

Run `npm ci`, `npm test` and `npm run build`. Start the real development server on
127.0.0.1:5232 and allow Vite's initial dependency compilation to finish. This is
not a cold-start timing benchmark; the callback retains its five-second timeout.

```sh
npm run dev -- --host 127.0.0.1 --port 5232 --strictPort
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=view-scroll open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=view-scroll run-code --filename tests/browser/view-scroll.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=view-scroll close
```

Replay the same callback with the actual production dist served on the same port.
Close browsers and stop servers afterward. No dependency changes are required.
