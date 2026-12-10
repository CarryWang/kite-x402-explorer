# Snippet language selector layout regression

The real App opens a service details modal with eight code languages. The fixture
uses a schema-valid synthetic directory entry and local health HTTP replies. It
does not replace components, styles or React state. Clipboard transport is mocked;
there is no physical clipboard, wallet, signing, RPC or payment integration claim.

Seven cases preserve complete cURL copying and check the language selector at
320/375/480/768/1024/1440 pixels. Bounds are measured before focus/click, so native
automatic horizontal scrolling cannot hide initial overflow. All eight languages
must stay within their selector, accept keyboard activation and render distinct
unchanged snippets. This fixes the language header, not every mobile modal area.

Run `npm ci`, `npm test`, and `npm run build`. Then start the actual development
server and run the Playwright CLI callback:

```sh
npm run dev -- --host 127.0.0.1 --port 5222 --strictPort
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=snippet-tabs-layout open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=snippet-tabs-layout run-code --filename tests/browser/snippet-tabs-layout.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=snippet-tabs-layout close
```

Stop the development server, serve the completed `dist` directory on127.0.0.1:5222,
and repeat the identical callback against production (for example with
`python -m http.server 5222 --bind 127.0.0.1 --directory dist`). Close browsers and
stop servers after each run. Validation uses Chromium; other browser engines,
screen-reader devices and real clipboard/provider integrations are not covered.
