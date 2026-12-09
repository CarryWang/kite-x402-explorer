# Directory card layout regression

Start the real app at the fixture origin after installing the existing lockfile:

```sh
npm ci
npx vite --host 127.0.0.1 --port 5210 --strictPort
```

In a second terminal, run the checked-in Playwright CLI callback:

```sh
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=directory-grid open http://127.0.0.1:5210
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=directory-grid run-code --filename=tests/browser/directory-mobile-grid.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=directory-grid close
```

The result must report `passed: 6`, `failed: 0`, and an empty `pageErrors` array. It loads three schema-valid synthetic services into the real App, DirectoryView and ServiceCard at widths 320, 360, 375, 480, 768 and 1440. Check card bounds against the main content area, internal overflow, both existing action buttons and their keyboard focus. The desktop sample keeps three columns. The original 360px minimum clips cards in the first three widths; a container-bounded minimum preserves the larger layouts.

Only directory/health HTTP responses and external network access are controlled. No component or style is replaced, and no wallet, signature, chain RPC or payment is used. This checks directory cards and ordinary short endpoint content, not every page or arbitrary long manifest text. The callback also works against `npm run build` followed by `npx vite preview --host 127.0.0.1 --port 5210 --strictPort` after stopping the dev server.
