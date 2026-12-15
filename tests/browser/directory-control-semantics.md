# Directory control semantics regression

After `npm ci`, start the real app:

```sh
npx vite --host 127.0.0.1 --port 5214 --strictPort
```

Run the checked-in Playwright CLI callback from a second terminal:

```sh
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=directory-controls open http://127.0.0.1:5214
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=directory-controls run-code --filename=tests/browser/directory-control-semantics.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=directory-controls close
```

Expect seven passes, zero failures and an empty `pageErrors` array. The callback exercises the real App and DirectoryView with three schema-valid synthetic services. It preserves a search/clear behavior control, then checks stable browser-accessible names for search, auto-refresh and sort, named category/status/health groups, current `aria-pressed` values, Space activation, actual filtered/sorted service names and reset. It also records the three input/select boxes and typography at1440px for original/fixed comparison. It does not replace components or inject styles.

The filter button labels stay stable while `aria-pressed` describes their current state, following the [WAI-ARIA button pattern](https://www.w3.org/WAI/ARIA/apg/patterns/button/). These are browser role/name/state checks, not a screen-reader device audit or a full accessibility certification.

Directory and health HTTP responses are controlled; health replies are offline503 failures. Other external requests are denied. No wallet, signature, real RPC or payment is used. Query rules, visible labels/styles and handlers remain unchanged. The same callback runs against a fresh `npm run build` followed by `npx vite preview --host 127.0.0.1 --port 5214 --strictPort` after stopping development.
