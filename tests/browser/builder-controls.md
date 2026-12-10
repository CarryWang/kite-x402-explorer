# Manifest Builder native control regression

The real App/Manifest Builder uses local schema-valid directory fixtures. Only
directory/health HTTP, external-network isolation and clipboard transport are
mocked. Components, CSS and React state are unchanged by the fixture. It does not
sign, contact RPCs, submit GitHub PRs, or claim physical clipboard/screen-reader tests.

Seven cases preserve preset selection/full YAML copy, link all eight visible field
labels to their native controls, edit named fields and status/network/recipient,
distinguish repeated endpoint fields by group, remove an endpoint through its named
keyboard action while keeping unique native IDs, and expose category pressed states
while preserving the one-to-three limit. All changes must update actual generated YAML.

After `npm ci`, `npm test` and `npm run build`, run the actual development server:

```sh
npm run dev -- --host 127.0.0.1 --port 5223 --strictPort
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=builder-controls open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=builder-controls run-code --filename tests/browser/builder-controls.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=builder-controls close
```

Stop development, serve actual `dist` on 127.0.0.1:5223, and repeat the same callback
(for example `python -m http.server 5223 --bind 127.0.0.1 --directory dist`). Close
browsers and servers afterward. Chromium regression is not a full accessibility audit.
