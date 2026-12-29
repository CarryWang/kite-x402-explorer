# Kite x402 Explorer • Second four-week plan

- **Target dates** 2026-12-15 through 2027-01-11 in Asia/Shanghai
- **Branch** `main` is the only branch for daily work and delivery.
- **Baseline** `a129ff4` from the [first release candidate](../../RELEASE_NOTES.md)

The first two weeks address the outstanding probe, registry, challenge, and proof issues. The next two weeks help people find services, compare endpoints, and track changes in a browser-local watchlist.

## Daily delivery

- Check the working tree, `origin/main`, and relevant PRs before starting. Fast-forward a clean local `main` to the remote tip. Preserve unrelated work and check for a pending daily commit before making changes. If another PR covers a task, verify the behavior through the normal entry point and address a remaining gap or add missing regression coverage.
- Work through the rows in order. Make one focused commit per Shanghai date for this cycle. Include one completion row with the actual date, commit subject, verification results, and any remaining limits. Resume a missed row on the next run. A repeat run should verify or retry the existing push.
- Run `npm test` and `npm run build` before committing. Exercise changed browser flows with Chromium. For runtime, packaging, or server changes, run the production smoke check in an isolated Demo container and the affected fixture checks.
- Commit on `main` and run `git push origin main`. Fetch the remote tip and verify that `origin/main` contains the daily commit before reporting success. If the remote advances, reconcile the changes and rerun the checks before retrying. Never force-push or create a delivery branch.
- Review the week's commits on `main` and the status of related PRs every weekend. Track any conflicts or open findings and preserve the daily commits.
- Use offline keys, controlled fixtures, and read-only observations. Keep payments unfunded and identify all simulation and fixture evidence explicitly.

## Week 1 • Reliable directory and health checks

| Day | Target date | Deliverable and acceptance check |
| --- | --- | --- |
| 1 | 2026-12-15 | Refresh the locked viem dependency tree. Verify a clean install, production audit, Chromium flows, and the isolated Docker image. |
| 2 | 2026-12-16 | Stabilize probe scheduling in `App.tsx`. Repeated identical directory refreshes must allow a long batch to finish while metadata updates remain visible. |
| 3 | 2026-12-17 | Scope cached health to directory source and service identity, including network and endpoint. Discard obsolete results on changes, removal, or invalid cache data. |
| 4 | 2026-12-18 | Guard manual and batch probe completion against races. A late result must preserve a newer check, including after a service is replaced under the same name. |
| 5 | 2026-12-19 | Handle Official cold starts and slow refreshes. Clear the previous Demo selection on a source switch, align probe deadlines with registry work, and test recovery. |
| 6 | 2026-12-20 | Distinguish observed failures, unavailable probes, and stale observations on cards and in details. Count only valid observations in latency summaries. Check filters and explanations. |
| 7 | 2026-12-21 | Automate isolated Official-mode smoke tests alongside Demo in CI. Cover a pinned snapshot, failed refresh, and recovery. Recheck the first cycle's existing outbound boundary tests. |

## Week 2 • Challenge validation and proof privacy

| Day | Target date | Deliverable and acceptance check |
| --- | --- | --- |
| 8 | 2026-12-22 | Sanitize proof storage on save, import, and legacy reads. Strip reusable authorization material and verify old records remain readable after migration. |
| 9 | 2026-12-23 | Apply the same redaction to proof details, copy actions, JSON, and CSV. Assert a recognizable fixture signature is absent from all outputs. |
| 10 | 2026-12-24 | Validate challenge version, scheme, network, asset, amount, recipient, and timeout in the shared parser. Cover malformed and unsupported options as well as valid Kite fixtures. |
| 11 | 2026-12-25 | Bind the selected challenge to the intended service and price before simulated signing. Test mismatched terms, expired challenges, and a valid offline control. |
| 12 | 2026-12-26 | Preserve evidence provenance across receipt imports. Treat ambiguous legacy failures as unverified and test contradictory settlement fields. |
| 13 | 2026-12-27 | Explain rejection reasons and evidence scope in the playground and receipt viewer. Exercise keyboard navigation and recovery after an invalid import. |
| 14 | 2026-12-28 | Exercise success, 502, expiry, and receipt round trips in Chromium. Check browser storage and downloads for fixture secrets and verify the prior release blockers against the combined branch. |

## Week 3 • Finding and comparing services

| Day | Target date | Deliverable and acceptance check |
| --- | --- | --- |
| 15 | 2026-12-29 | Make directory filters and sort order restorable from a URL. Validate query values and cover Back, Forward, and Reset. |
| 16 | 2026-12-30 | Add a copyable service detail link scoped to directory source and service name. Handle loading, missing entries, and source mismatches without opening a different service. |
| 17 | 2026-12-31 | Compare decimal endpoint prices exactly in directory sorting. Cover tiny amounts, equal prices, and services without a usable price. |
| 18 | 2027-01-01 | Let visitors select up to three services for comparison, remove one, or clear the selection. Preserve choices while filtering and reconcile changes on refresh. |
| 19 | 2027-01-02 | Show the selection side by side with network, endpoint method and path, listed pricing, and observation time. Label missing fields and distinguish quoted prices from observed health. |
| 20 | 2027-01-03 | Add a shareable comparison link for registered entries. Restore only validated service identities, handle removed services, and exclude local drafts and payment data. |
| 21 | 2027-01-04 | Exercise discovery and comparison from a fresh browser session at desktop and phone widths. Check keyboard access, focus restoration, and readable long values. |

## Week 4 • Watching services and preparing a release

| Day | Target date | Deliverable and acceptance check |
| --- | --- | --- |
| 22 | 2027-01-05 | Add a browser-local watchlist for registered services, scoped to directory source. Test storage denial, invalid entries, and persistence after reload. |
| 23 | 2027-01-06 | Add a watched-services filter with an empty state, removal controls, and a way to identify missing services after refresh. |
| 24 | 2027-01-07 | Compare consecutive fresh snapshots for watched entries. Detect endpoint, network, and price changes while ignoring order-only differences and stale refreshes. |
| 25 | 2027-01-08 | Show what changed with previous and current values, snapshot provenance, and an acknowledgement control. Check that a later change is visible again. |
| 26 | 2027-01-09 | Export a read-only watchlist report with approved metadata and timestamps. Check the output for private headers, authorization material, and unverified payment claims. |
| 27 | 2027-01-10 | Run the watchlist flow against controlled registry changes in Chromium. Verify stale recovery, removal, and reload. Review the full branch and run the production checks. |
| 28 | 2027-01-11 | Reconcile all 28 rows with Git history and the remote branch. Record the latest test, audit, bundle, and smoke results, deployment steps, remaining gaps, and PR status in the release notes. |

## Completion record

| Day | Actual date | Commit subject | Verification and notes |
| --- | --- | --- | --- |
| 1 | 2026-12-15 | `fix: update viem and ws in the production lockfile` | Locked viem 2.58.13 and ws 8.23.1. Clean install passed. Production audit went from two high-severity entries to zero findings. All 321 tests, the build, three Chromium checks, and the offline Docker Demo smoke check passed. Packaged JS and CSS total 739,851 bytes, or 222,855 bytes with per-file gzip. |
| 2 | 2026-12-16 | `fix: keep health probe timing independent of directory polls` | Metadata updates now preserve active and queued probes and the selected timer. With auto-refresh off, unchanged targets stay idle until a manual check. A six-service queue and a Chromium fixture covered repeated directory polls and a pending manual check. All 656 tests, the production build, and four Chromium tests passed. |
| 3 | 2026-12-17 | `fix: scope cached probe results to the current directory and service` | Health restores only after the directory source, service name, network, base URL and probe endpoint match. Replaced, removed and invalid observations leave session storage before probing. Tests covered partial corruption and storage limits. A Chromium fixture verified same-source reloads and a switch from Demo to Official while probes were pending. All 657 tests, the production build and five Chromium tests passed. |
| 4 | 2026-12-18 | `fix: prevent late health probes from replacing newer checks` | Superseded manual probes are cancelled. Late batch responses cannot overwrite newer session results. The detail dialog resets for a replacement target even when its name stays the same. Tests covered queued checks, returning to an earlier target, and out-of-order responses. An offline Chromium fixture verified the replacement could be checked immediately. All 661 tests, the production build and six Chromium tests passed. |
| 5 | 2026-12-19 | `fix: handle Official cold starts and allow time for registry refreshes` | Cold or invalid Official responses clear the previous Demo selection without claiming a new snapshot. Official probes allow 16.5 seconds for registry and endpoint work. Demo keeps its 4.5-second limit. Offline tests covered the 30-second retry delay, slow responses and recovery. All 665 tests, the production build, eight Chromium tests and the isolated Docker Demo smoke check passed. Weekend review confirmed the earlier daily commits and the merged queued-cancellation and timestamp fixes (#320 and #357) on main. |
| 6 | 2026-12-20 | `fix: distinguish service errors, unavailable probes and stale health checks` | Cards, filters and details distinguish endpoint errors from unavailable probes. Observations expire after two minutes or when the directory goes stale. Only current successful responses contribute latency. Replaced the ambiguous v1 session cache. All 671 tests, the build, nine Chromium tests, seven directory control checks and an isolated Docker Demo smoke check passed. Weekend review confirmed the prior daily commits and integrations on main. Six drafts and 50 PRs awaiting workflow approval remain open. |
| 7 | 2026-12-21 | `test: verify pinned Official registry recovery in isolated CI` | CI runs the packaged server in separate network-isolated Demo and Official containers. A synthetic commit and controlled registry responses cover cold failure, pinned loading, stale retention, the retry delay and recovery. Both container checks passed locally, along with all 672 tests, the production build and ten Chromium tests. Rechecked all nine outbound boundary tests from the first cycle. Merged #378 and #401 separately and closed #380 and #381 for synthetic telemetry. |
| 8 | 2026-12-22 | `fix: remove signed authorizations from stored payment proofs` | Saves, imports and legacy reads retain only receipt metadata and unsigned authorization fields. Blocked migrations return redacted data and retry on the next read. Malformed addresses cannot hide neighboring records, covering the case raised in #352. All 679 tests, the production build, 12 Chromium tests and 14 browser checks for search and cross-tab updates passed using offline fixtures. Merged #424 separately. Held #413 because accepted YAML can fail in the JSON editor. |
| 9 | 2026-12-24 | `fix: redact payment signatures from proof views and exports` | Proof details, clipboard copies and JSON and CSV exports share the storage allowlist. Legacy signatures are validated before removal. The demo inspector hides signed headers, signature fields and responses that echo the current signature. All 940 tests, the production build, 26 Chromium tests, bundle limits and both network-isolated Docker smoke checks passed. Demo requests used local fixtures only. All 49 PR merges passed main CI. Closed #460 and #478. Held 12 drafts, #413 for unsafe YAML conversion and #445 for a network-name regression. |
| 10 | 2026-12-28 | `fix: validate Kite payment challenges before demo signing` | The shared parser requires explicit v2 exact offers on a canonical Kite network, the matching asset and token domain, a positive uint256 amount, a nonzero recipient and a bounded integer timeout. The demo rejects invalid responses before signing and reserves the offline fixture for failed requests. All 1,089 tests, the build, 46 Chromium tests, bundle budgets and both network-isolated Docker smoke checks passed. Separately reviewed 132 PRs, merged 103, closed five duplicates and held 17 drafts and seven unresolved changes. |
