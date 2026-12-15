# Four-week explorer release notes

The December 15, 2026 release review covers the first four-week candidate at `a129ff4`. The [second four-week plan](superpowers/plans/2026-12-15-four-week-explorer.md) continues on `main`. Keep the candidate in staging while the remaining verification gaps are open.

## Changes in this candidate

- The official service directory records the source commit, last successful fetch, and rejected manifests. The browser shows loading, unavailable, empty, and stale directory states.
- Official health probes require approved service and facilitator origins. Probes have concurrency limits, and the public probe and proxy routes have independent request limits.
- The playground and exports identify simulated receipts and fixture outcomes. The 502 regression check compares buyer and seller balances and transfers in a local test ledger. Diagnostic reports carry their evidence scope and `settlementVerified: false`.
- The server exposes process liveness, directory readiness, and aggregate request metrics. CI exercises the browser flows and the production container with its network disabled.

## Stage the Docker image

Check out the reviewed revision, then build and start the same image used for the production smoke check. This example publishes the port only on the staging host's loopback interface.

```sh
docker build -t kite-explorer:roadmap .
docker run --detach --name kite-explorer-stage -p 127.0.0.1:3001:3001 \
  -e REGISTRY_SOURCE=demo -e CORS_ALLOWED_ORIGINS= kite-explorer:roadmap
npm run test:production
```

The smoke script expects Demo mode and uses `http://127.0.0.1:3001` by default. Set `SMOKE_BASE_URL` for a different staging address. To verify the image in isolation, use the [network-isolated packaging check](../README.md#-docker-production-deployment).

For an Official instance, recreate the container with `REGISTRY_SOURCE=official` and network access to GitHub. Set `REGISTRY_COMMIT` to a reviewed full 40-character commit SHA for a reproducible directory. With no pin, each refresh resolves the upstream `main` commit first. Use these optional settings only for the instance that needs them.

| Setting | Purpose |
| --- | --- |
| `OFFICIAL_PROBE_ALLOWED_ORIGINS` | Enable live probes for exact, comma-separated HTTPS origins. Include both the approved service and facilitator origins. An empty list disables official live probes. |
| `OUTBOUND_ALLOWED_ORIGINS` | Add exact HTTPS origins to the general relay allowlist. |
| `CORS_ALLOWED_ORIGINS` | Allow exact HTTPS origins for separate browser clients. Leave empty for the bundled same-origin app. |

Use `GET /api/health` for liveness and `GET /api/ready` for readiness. In Official mode, verify readiness returns HTTP 200 and `/api/services` shows the intended commit with a fresh snapshot. Readiness reports HTTP 503 during a cold start or after a failed refresh. `GET /api/metrics` returns process-local request counts and timings that reset on restart. See [directory configuration and recovery behavior](../README.md#directory-source).

## Operating limits

- The proxy accepts GET, HEAD, and POST. JSON request bodies are capped at 64 KiB, upstream responses at 1 MiB, and upstream requests at three seconds. Outbound redirects are refused.
- Per 60-second window, the proxy accepts up to 120 requests per socket peer and 600 per process. The probe endpoint accepts up to 600 per socket peer and 3,000 per process. HTTP 429 responses include `Retry-After`. Clients behind a single reverse proxy can share its peer budget.
- The official registry accepts at most 10,000 tree entries and 200 manifests, with four concurrent manifest reads and a 12-second refresh deadline. A failed refresh preserves the last good snapshot as stale. The snapshot is process-local and resets on restart.
- Official probes report observed readiness from approved endpoints. The payment simulator is available in Demo mode only, and its receipts and local ledger entries carry simulation or fixture provenance.

## First candidate verification at `a129ff4`

- `npm test` passed all 321 tests, including stalled registry, DNS failure, and malformed upstream response fixtures. `npm run build` and all three Chromium end-to-end tests passed.
- The Linux arm64 production image passed the Demo smoke test with `--network none`. Its JavaScript and CSS totaled 732,066 bytes, or 217,501 bytes when each asset was gzipped separately.
- The candidate audit reported two high-severity entries in the `viem` → `ws` dependency chain. Commit `880f49b` updated the lockfile. The integration on `main` uses `viem` 2.58.13 and pins `ws` to 8.23.1. The production audit reported zero findings after integration.
- The weekly integration reviews recorded probe cancellation and stale health evidence on directory refresh as merge blockers. See [the November 28 and December 5 reviews](superpowers/plans/2026-11-13-four-week-explorer.md#weekly-review-2026-11-28), [PR #135](https://github.com/CarryWang/kite-x402-explorer/pull/135), and [PR #243](https://github.com/CarryWang/kite-x402-explorer/pull/243).

The [daily completion record](superpowers/plans/2026-11-13-four-week-explorer.md#daily-completion-record) has 23 of 28 days with a matching release-branch commit and plan entry, including this Day 28 catch-up. The remaining five days are as follows.

| Day | Verification gap |
| --- | --- |
| 4 | Existing tests cover outbound DNS, timeouts, redirects, and address boundaries. A separate daily commit is missing. |
| 6 | Demo smoke runs in CI. The official-mode smoke automation is still outstanding. |
| 13 | The UI distinction between observed service failures, failed probes, and stale evidence remains open. |
| 15 | Full strict payment-challenge validation remains open. |
| 20 | Redaction of reusable signature and authorization material in stored and exported proof logs remains open. |
