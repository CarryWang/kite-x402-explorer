# Four-Week Explorer Implementation Plan

> **For agentic workers:** Use `superpowers:executing-plans` for each daily task. Each day ends with one independently verifiable commit.

**Goal:** Make the existing explorer a trustworthy directory and diagnostic tool over 28 consecutive days, 2026-11-13 through 2026-12-10.

**Architecture:** Keep demo payment routes separate from official directory data and live observations. Validate outbound targets on the server, display provenance in the browser, and report only observed diagnostic and receipt evidence. Real fund movement is outside this plan.

**Tech Stack:** TypeScript, React, Vite, Express, Node test runner, Docker, GitHub Actions.

**Spec:** [Current project scope and limitations](../../../README.md) and the user-approved 28-day schedule in this chat.

## Global Constraints

- One focused, buildable commit per calendar day.
- Run `npm test` and `npm run build` before every commit; run production smoke checks for server changes.
- Never label demo output as a live payment or verified balance change. Do not send funded payments under this plan.
- Review new open PRs before duplicating their work, and preserve daily commits when integrating into `main`.

## Review Focus

- Reject untrusted proxy URLs or DNS results that could contact private addresses.
- Treat stale or missing official registry data as unavailable.
- Fail or mark unavailable diagnostics without observed evidence.
- Distinguish simulated signatures and receipts from on-chain settlement proof.
- Keep reusable authorization data out of exported logs.

## Daily Tasks

For behavior changes, write a failing regression test, run it, implement the scoped change, rerun affected and global checks, then make the day's single commit. File paths for later days are starting points; inspect current code before editing.

| Day | Date | Deliverable and primary files | Commit |
| --- | --- | --- | --- |
| 1 | 11-13 | Correct payment claims in `README.md`, `docs/ROADMAP.md`, `DocsView.tsx`, and `PlaygroundView.tsx`; record this schedule. | `docs: align roadmap with verified capabilities` |
| 2 | 11-14 | Validate directory mode, commit, and outbound origins at startup in `server/config.ts`. | `refactor: validate server configuration at startup` |
| 3 | 11-15 | Limit proxy methods, request size, and forwarded headers in `server/index.ts` and `server/outbound.ts`; update vulnerable runtime transitive dependencies and verify `npm audit --omit=dev`. | `fix: constrain proxy requests and responses` |
| 4 | 11-16 | Cover DNS, timeout, redirects, and edge addresses in `tests/outbound.test.ts`. | `test: cover outbound request boundaries` |
| 5 | 11-17 | Define stable typed probe results in server and browser prober. | `refactor: define explicit probe results` |
| 6 | 11-18 | Smoke-test demo and official modes in `scripts/smoke-production.mjs` and CI. | `test: smoke both directory modes` |
| 7 | 11-19 | Show accessible loading, failure, empty, and stale directory states in `App.tsx`. | `feat: show directory loading and stale states` |
| 8 | 11-20 | Reject duplicate registry names, bad paths, and oversized trees in `server/official-registry.ts`. | `fix: reject ambiguous registry entries` |
| 9 | 11-21 | Test registry refresh, stale fallback, and recovery in `tests/official-registry.test.ts`. | `test: cover registry refresh and recovery` |
| 10 | 11-22 | Show source commit, fetch time, and errors in directory details. | `feat: display registry provenance` |
| 11 | 11-23 | Enable official live probes only for operator-approved origins. | `feat: allow approved official service probes` |
| 12 | 11-24 | Bound server and browser probe concurrency. | `fix: bound concurrent health probes` |
| 13 | 11-25 | Separate service failure, probe failure, and stale observation in the UI. | `feat: distinguish health evidence states` |
| 14 | 11-26 | Test directory refresh and probe integration, including source changes. | `test: verify directory and probe integration` |
| 15 | 11-27 | Validate challenge network, asset, amount, recipient, and deadline in `challenge-parser.ts`. | `fix: validate payment challenges strictly` |
| 16 | 11-28 | Test offline authorization chain, nonce, expiry, and tampering failures. | `test: cover authorization failure cases` |
| 17 | 11-29 | Add a controlled unfunded seller failure fixture. | `feat: add instrumented seller fixture` |
| 18 | 11-30 | Verify failure leaves a test ledger unchanged and label the evidence scope. | `test: verify zero deduction on failure` |
| 19 | 12-01 | Validate receipt source, status, and transaction evidence before export. | `feat: validate receipt evidence` |
| 20 | 12-02 | Redact signatures and reusable payloads from stored and exported logs. | `fix: redact sensitive proof data` |
| 21 | 12-03 | Exercise demo and diagnostic flows end to end in CI without funded transactions. | `test: cover playground diagnostic flow` |
| 22 | 12-04 | Expose safe request-count, failure, and duration metrics. | `feat: expose safe operational metrics` |
| 23 | 12-05 | Separate process liveness from registry readiness in health endpoints. | `feat: add service readiness checks` |
| 24 | 12-06 | Rate-limit public proxy and probe endpoints. | `fix: rate limit public endpoints` |
| 25 | 12-07 | Tighten CORS and browser security headers. | `fix: harden browser security headers` |
| 26 | 12-08 | Verify bundle size, Docker startup, and network-isolated smoke checks. | `chore: verify production packaging` |
| 27 | 12-09 | Inject registry timeout, DNS failure, and malformed upstream responses into production-path tests. | `test: exercise degraded production paths` |
| 28 | 12-10 | Record release notes, deployment steps, limits, and the 28-commit verification result. | `docs: prepare four week release` |

## Daily Completion Record

| Day | Commit | Tests | Build | Notes |
| --- | --- | --- | --- | --- |
| 1 | `docs: align roadmap with verified capabilities` | 229/229 passed | passed | Corrected claims; dependency audit found one high and two moderate runtime advisories for Day 3 |
| 2 | `refactor: validate server configuration at startup` | 233/233 passed; production smoke passed | passed | Centralized directory and outbound origin validation; checked `main` and recent PR heads for overlap |
| 3 | `fix: constrain proxy requests and responses` | 235/235 passed; production smoke passed; full `npm audit` 0 vulnerabilities | passed | Limited proxy methods, JSON requests, body and forwarded headers; updated patched dependency lockfile |
| 5 | `refactor: define explicit probe results` | 262/262 passed; production smoke passed | passed | Shared observed/unavailable probe contract; browser rejects malformed or mismatched results. Day 4 has no separately completed daily commit and remains to be reconciled at the weekly review. |
| 7 | `feat: show directory loading and stale states` | 264/264 passed | passed | Distinct accessible loading, unavailable, empty and stale notices; hide misleading empty results while loading or unavailable. Reviewed open PRs #66 and #67. Days 4 and 6 have no daily commits and remain for weekly review. |
| 8 | `fix: reject ambiguous registry entries` | 269/269 passed. Demo and official production smoke checks passed. | passed | Rejects duplicate names, invalid manifest paths and file types, and trees above 10,000 entries. Uses the GitHub branch reference to resolve the snapshot commit within the existing response limit. |
| 9 | `test: cover registry refresh and recovery` | 270/270 passed | passed | Tests expiry, the stale snapshot during backoff, recovery to a newer commit, and recovery from a cold start with a pinned commit. |
| 10 | `feat: display registry provenance` | 294/294 passed | passed | The directory details show the full source commit, last successful fetch, refresh errors, and errors for excluded manifests. A failed refresh preserves the previous snapshot's provenance. |
| 11 | `feat: allow approved official service probes` | 298/298 passed. Demo and official fixture smoke checks passed. | passed | Official probes check the current registry snapshot and a dedicated HTTPS origin allowlist for both service and facilitator. Probe requests use only the fixed GET endpoints. |
| 12 | `fix: bound concurrent health probes` | 301/301 passed. Production smoke and probe saturation checks passed. | passed | Limits browser requests to four per page and server probes to four per process. Cancels superseded batches and verifies that upstream failures release slots only after both requests settle. |
| 14 | `test: verify directory and probe integration` | 303/303 passed. Demo production smoke passed. | passed | Covers official snapshot recovery, mismatched probe evidence during refresh, and cache protection when switching from demo to official. The integration tests stub upstream responses. |
| 16 | `test: cover authorization failure cases` | 307/307 passed. Demo production smoke passed for the weekly candidate. | passed | Verifies serialized authorizations offline on both Kite domains using ephemeral keys. Covers nonce uniqueness, the signed deadline, and rejection of changes to chain, contract, nonce, validity window, payee, and amount. |
| 17 | `feat: add instrumented seller fixture` | 310/310 passed. Demo production smoke passed. | passed | The in-process seller issues an unfunded challenge, records authorization and upstream outcomes, and calls the local settlement hook only for the success control. Fixture responses carry test-only evidence. |
| 18 | `test: verify zero deduction on failure` | 311/311 passed | passed | An upstream 502 leaves both test balances and the transfer log unchanged. The success control updates the same ledger. The README documents the `test-fixture` scope and `settlementVerified: false`. |
| 19 | `feat: validate receipt evidence` | 314/314 passed. Demo production smoke passed. | passed | Validates source, HTTP status, and transaction evidence for JSON and CSV exports. Valid legacy receipts remain importable. The demo records simulation provenance, and reported settlements require independent chain verification. |
| 21 | `test: cover playground diagnostic flow` | 314/314 passed. Three Chromium tests and Demo production smoke passed locally. | passed | CI runs the Demo success and simulated 502 paths through proof export, plus diagnostic report export under blocked network access. |
| 22 | `feat: expose safe operational metrics` | 315/315 passed. Three Chromium tests and production smoke passed. | passed | `GET /api/metrics` exposes per-process request totals, 4xx and 5xx counts, early disconnects, and total and maximum durations as fixed numeric fields. |
| 23 | `feat: add service readiness checks` | 316/316 passed. Three Chromium tests and Demo and Official fixture smoke checks passed. | passed | `/api/health` reports process liveness. `/api/ready` uses the current official snapshot and recovers after a successful refresh. |
| 24 | `fix: rate limit public endpoints` | 318/318 passed. Three Chromium tests and production smoke passed. | passed | The proxy and probe have independent per-peer and per-process limits, with HTTP 429 and `Retry-After` on exhaustion. Local production checks verified both limits and recovery after the window reset. |
| 25 | `fix: harden browser security headers` | 319/319 passed. Three Chromium tests and both CORS smoke configurations passed. | passed | The API grants CORS only to configured HTTPS origins. Document headers restrict framing and resource loading, and the API adds a sandbox policy. The document policy retains `unsafe-eval` for Ajv. |
| 26 | `chore: verify production packaging` | 319/319 passed. Three Chromium tests and Docker production smoke passed with `--network none`. | passed on host and in Docker | The Linux arm64 image has 732,066 bytes of JS and CSS, or 217,501 bytes with per-file gzip. CI reports packaged bundle sizes. The production dependency audit reports two high-severity entries for the `ws` dependency of `viem`. |
| 27 | `test: exercise degraded production paths` | 321/321 passed. Both new production-path tests and the production smoke passed with Docker `--network none`. | passed | Tests use the production HTTP routes with a stalled registry, failed DNS lookup, and invalid upstream JSON. They verify that liveness survives a registry timeout and a valid probe still succeeds after an upstream failure. |
| 28 | `docs: prepare four week release` | 321/321 passed. Three Chromium tests and the Demo production smoke with Docker `--network none` passed. | passed on host and in Docker | Completed on 2026-12-15. [Release notes](../../RELEASE_NOTES.md) record staging steps, limits, and the audit of 23/28 daily commits. Days 4, 6, 13, 15, and 20 remain unverified as daily commits. |

Append one row before each later day's single commit.

### Weekly review, 2026-11-21

The existing outbound tests cover Day 4's DNS, timeout, redirects, and edge addresses. Day 4 has no separate commit.
The demo and official production smoke checks passed locally. Day 6's automated official-mode CI check remains open.

### Weekly review, 2026-11-28

The week has dated commits for Days 10, 11, 12, 14, and 16. Days 13 and 15 have no completion records.
Merge is on hold. An unchanged directory refresh can restart a long probe batch before it finishes. A directory source or endpoint change can also leave old health results visible under the same service name, and an earlier manual probe can replace the new result.
The review also found that the browser probe timeout is shorter than the server registry refresh budget and an official cold-start failure can leave the prior demo snapshot active in the UI.

### Weekly review, 2026-12-05

The weekly changes preserve the daily commits for Days 17, 18, 19, 21, 22, and 23. Day 20 proof-data redaction remains open. Integration into `main` depends on the November 28 changes. The outstanding issues include repeated probe cancellation during directory refresh and stale health evidence when a service source or endpoint changes.
