# Proof drawer search whitespace regression

The actual App reads three schema-valid synthetic records through its existing
localStorage adapter. They are simulated, expired or aborted examples; none claims
settlement and none contains a private key, authorization or signature.

Seven Chromium cases preserve exact/mixed-case/empty/unmatched searches; check
surrounding whitespace for service display name, endpoint, transaction hash and
payer address; preserve intersection with status pills; and keep the raw input
and selected status across drawer close/reopen. The endpoint case includes Unicode
non-breaking whitespace. Every case verifies byte-identical stored records.

Baseline: 2 pass / 5 actual matching failures. Only the query copy used for
matching changes. Input callbacks, storage, import/export, audit/status semantics,
styles and dependencies remain unchanged. This is separate from directory search
#134 and drawer import retention/audit/export work in #169/#188/#243.

Only external HTTP data/network access is isolated. No components or React state
are replaced. No import, export, clipboard, deletion, signing, RPC or payment
operation is executed. This verifies filtering, not payment or chain acceptance.

Run `npm ci`, `npm test`, `npm run build`, then start the real development server:

```sh
npm run dev -- --host 127.0.0.1 --port 5226 --strictPort
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=proof-search open about:blank
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=proof-search run-code --filename tests/browser/proof-search.mjs
npx --yes --package @playwright/cli@0.1.25 playwright-cli -s=proof-search close
```

Stop development, serve the actual production dist on 127.0.0.1:5226 and replay
the same callback. Close browsers and stop servers afterward. Other browser engines
and a full drawer accessibility review are outside this search regression.
