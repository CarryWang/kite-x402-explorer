# Kite x402 Service Explorer & Playground

> Autonomous AI Agent Micropayment Hub on the Kite Blockchain (EIP-155: 2366 / 2368).

![Kite x402 Icon](/public/kite-icon.svg)

## 📌 Overview

**Kite x402 Service Explorer & Playground** is an open-source developer hub and interactive execution sandbox tailored for the [Kite](https://gokite.ai) agentic economy. It displays `service.yaml` manifests from [`kite-x402-services`](https://github.com/gokite-ai/kite-x402-services), performs read-only diagnostics, and demonstrates the x402 request flow locally.

The bundled service directory and `/api/mock-x402` route are demonstration data. Their addresses and availability labels are not verified payment destinations. The mock route does not contact a facilitator or settle a transaction; generated proof records are marked `simulated`. The escrow, channel, dispute, revenue-share, reputation, semantic-cache, compute-router, data-attestation, and session-allowance modules are local prototypes rather than deployed contracts or services. Credit, attestation discounts, cache discounts, and delegated spend approval require trusted external verification before production use.

### Directory source

The default `REGISTRY_SOURCE=demo` serves the bundled examples. Set
`REGISTRY_SOURCE=official` to read `services/*/service.yaml` from
`gokite-ai/kite-x402-services`. Optionally set `REGISTRY_COMMIT` to a full
40-character SHA; otherwise each refresh resolves main and pins every manifest
to that commit. The API and UI expose source, commit, last successful fetch time,
staleness and validation errors. The browser loads this API and retries every
minute; the server refreshes at most every five minutes and coalesces concurrent
requests. A failed refresh retains the last good process-local snapshot and backs
off for 30 seconds. An unsuccessful first fetch returns 503 with no demo fallback.
Snapshots reset on restart. Invalid manifests are excluded with per-file errors;
transport failures and trees with duplicate names or invalid manifest paths
retain the entire previous snapshot. Registry work is capped at 10,000 tree
entries, 200 manifests, four concurrent reads, 64 KiB per manifest and a
12-second deadline.

Official directory entries are registration metadata, not verified payment
destinations. The payment simulator is disabled in official mode. Live probes
are disabled by default. Set `OFFICIAL_PROBE_ALLOWED_ORIGINS` to a comma-separated
list of approved HTTPS origins. Include both the approved service origin and
`https://facilitator.pieverse.io` to probe that service. The server uses the
current official snapshot and sends GET requests to the service's `/healthz`
and the facilitator's `/v2/supported`. A missing or stale snapshot prevents
probing. This list is separate from the general relay allowlist.

### Key Capabilities

1. **Service Directory & Inspection**:
   - Multi-facet filtering by category (`AI`, `Search`, `DeFi`, `Weather`, `Data`), status (`live`, `testnet`, `draft`), and network.
   - Deep endpoint inspection drawer with parameter schemas, pricing, token unit conversion, and multi-language client code generator (cURL, TypeScript, Python, Agent Tool).

2. **Interactive x402 Protocol Playground**:
   - 3-step local protocol demonstration:
     - **Step 1**: Discover HTTP 402 challenge & parse `PAYMENT-REQUIRED` headers.
     - **Step 2**: Construct a simulated authorization with an isolated sandbox key. The local mock flow disables browser-wallet signing.
     - **Step 3**: Send the simulated `PAYMENT-SIGNATURE` to `/api/mock-x402` and inspect its HTTP 200 response.
   - Local failure demonstrations and signature deadline validation do not establish on-chain balance changes.

3. **Health Probing & Latency Telemetry**:
   - Automated periodic probing against unmonetized `/healthz` and `/api/probe/:serviceName`.
   - Real-time status indicators (Healthy, Degraded, Down) with exact roundtrip millisecond latency metrics.
   - Auto-refresh controls (Off / 15s / 30s / 60s) and global telemetry status bar.

4. **Local Proof Logs & Receipt Export**:
   - Local `localStorage` history of observed challenges and simulated authorization attempts.
   - `x402-receipt-v1.json` export marks local demonstrations as `simulated`; it is not proof of settlement.

5. **Manifest Visual Builder & Schema Linter**:
   - Form-based `service.yaml` generator with real-time Ajv validation against `service.schema.json`.
   - Preset templates for AI reasoning agents, DeFi oracles, and web crawlers.
   - Direct GitHub PR submission deep linker and Git CLI script generator.

6. **Kite Testnet E2E Suite**:
   - Read-only checks for RPC block heights, pieUSD domain separator and facilitator capabilities; an offline EIP-3009 signature roundtrip is separate. Payment failure/zero-deduction evidence remains blocked until a seller integration is available.

7. **Multi-Agent Quorum Consensus Engine**:
   - Byzantine fault-tolerant M-of-N decentralized AI inference verification.
   - Collects signed output digests from independent agent nodes and validates cryptographic integrity.
   - Dynamically calculates weighted micropayment rewards proportional to compute units provided by agreeing nodes, while slashing or penalizing dissenting and rogue outputs.
   - Enforces time-locked expiration windows with automated 100% client refund guarantees if quorum cannot be achieved.

---

## 🚀 Quick Start

Run `npm test` for payment safety regression tests and `npm run build` before deploying changes.

Run `npx playwright install --only-shell chromium` once, then run `npm run test:e2e` after the production build to test the Demo and diagnostics in Chromium. The tests start the local Demo server and block external API requests.

The current 28-day development schedule and daily completion record are in [the implementation plan](docs/superpowers/plans/2026-11-13-four-week-explorer.md).

### Standalone contributed components

The components introduced in PRs #44–55 and #57–63 are reusable source modules, not mounted explorer views. They do not add live block, gas, validator, or transaction data sources. Any caller must provide observed data and appropriate styling before presenting them as operational telemetry. The existing app's proof and payment flows remain governed by their own evidence checks; a local or imported receipt does not by itself prove chain settlement.

### Diagnostic evidence

The testnet suite performs read-only RPC and facilitator capability checks, compares DOMAIN_SEPARATOR on chain, and separately signs/recovers an ephemeral authorization offline. RPC/CORS failures never generate block heights or successful checks. Reports include the evidence scope and `settlementVerified: false`. Live zero-deduction verification requires observations from the seller and facilitator and on-chain balance evidence. No payment is submitted by this suite.

The in-process seller test compares buyer and seller balances and the transfer log before and after a simulated upstream HTTP 502. A successful control uses the same settlement hook and updates the local ledger. The fixture labels its evidence `scope: "test-fixture"` and `settlementVerified: false`.

### Operational metrics

`GET /api/metrics` returns aggregate API counts and whole-millisecond durations for the current server process. `requests` counts each finished or interrupted request once. `clientErrors` and `serverErrors` count HTTP 4xx and 5xx responses, and `abortedRequests` counts early disconnects. The Demo payment challenge is an expected HTTP 402. `durationMs` reports the total and maximum over the same requests. Collection starts after CORS preflight handling. Scrapes leave the counters unchanged, and each server restart resets the totals.

### Health checks

`GET /api/health` returns HTTP 200 as soon as the process can answer requests. Use `GET /api/ready` to check directory readiness. Demo mode starts ready. Official mode returns HTTP 503 until it loads a valid snapshot and after any failed refresh. Readiness checks start a refresh when one is due and return the current snapshot status immediately. The registry shares in-flight refreshes and backs off after a failure.

### Browser access

The bundled app uses the same origin as the API in production, and Vite proxies API requests during development. Set `CORS_ALLOWED_ORIGINS` to a comma-separated list of exact HTTPS origins for separate browser clients. Those clients can use GET, HEAD, and POST with Accept, Content-Type, and Payment-Signature headers. The API exposes Payment-Required, Payment-Response, and Retry-After to allowed origins.

The document content security policy permits the configured testnet RPC and facilitator for diagnostics and the Google Fonts assets used by the UI. The manifest validator requires `unsafe-eval` for its browser-side Ajv compilation. API responses carry a sandbox policy when opened as documents.

### Prerequisites
- Node.js >= 20
- npm >= 10

### Installation

```bash
git clone https://github.com/CarryWang/kite-x402-explorer.git
cd kite-x402-explorer
npm install
```

### Running Locally

```bash
# Start Vite development server (Port 5173)
npm run dev

# Start Node.js x402 CORS Proxy & Relay server (Port 3001)
npm run server

# Or run both concurrently:
npm run dev:all
```

Open [http://localhost:5173](http://localhost:5173) in your browser.

---

## 🐳 Docker Production Deployment

Build and run the unified container (serves both optimized SPA assets and proxy endpoints):

```bash
# Build production Docker image
docker build -t kite-x402-explorer .

# Run container on port 3001
docker run -d -p 3001:3001 --name kite-explorer kite-x402-explorer
```

Access the application at [http://localhost:3001](http://localhost:3001).

The runtime installs only production dependencies and starts the locally installed
TypeScript loader directly, so startup does not need access to the npm registry.
After starting the container, run `npm run test:production` to verify the health
endpoint, service registry, manifest validation, mock x402 challenge, and built SPA
assets. Set `SMOKE_BASE_URL` if the server uses a different address or port.

Run `npm run report:bundle` after a build to measure JavaScript and CSS asset
sizes. The gzip totals sum the compressed size of each file.

CI runs the smoke checks and reports the packaged bundle sizes inside the
production Docker container with networking disabled. To reproduce that check
after building the image, run:

```bash
docker run --rm --detach --network none --name kite-packaging-check kite-x402-explorer
docker exec -i kite-packaging-check node --input-type=module < scripts/smoke-production.mjs
docker exec -i kite-packaging-check node --input-type=module < scripts/report-bundle-size.mjs
docker stop kite-packaging-check
```

---

## ⛓️ Network Specifications

| Environment | CAIP-2 Network | Chain ID | Asset Contract | Token Symbol | Facilitator Endpoint |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Kite Testnet** | `eip155:2368` | 2368 | `0x38129cf4CE5E183eFF248F42A7D345Bb1B47621A` | `pieUSD` (18 dec) | `https://facilitator.pieverse.io/v2` |
| **Kite Mainnet** | `eip155:2366` | 2366 | `0x7aB6f3ed87C42eF0aDb67Ed95090f8bF5240149e` | `USDC.e` (6 dec) | `https://facilitator.pieverse.io/v2` |

---

## 📁 Repository Structure

```
kite-x402-explorer/
├── docs/
│   ├── ARCHITECTURE.md          # Technical flowcharts & protocol specifications
│   └── ROADMAP.md               # Weekly milestone tracker
├── server/
│   └── index.ts                 # Express proxy, mock simulator, and health endpoints
├── src/
│   ├── components/
│   │   ├── builder/             # Manifest Visual Builder & PR Submission Modal
│   │   ├── common/              # Navbar, StatusBadge, ProofLogDrawer, ErrorBoundary
│   │   ├── directory/           # DirectoryView, ServiceCard, ServiceDetailModal
│   │   ├── docs/                # Architecture & Protocol Documentation View
│   │   ├── e2e/                 # Kite Testnet E2E Suite & Diagnostic Runner
│   │   └── playground/          # Interactive x402 Protocol Tester & Visualizer
│   ├── lib/                     # Viem chains, EIP-3009 typed data, receipt exporter
│   ├── services/                # Health prober, proof logger, schema validator
│   ├── styles/                  # CSS variables, Web3 dark-mode design system
│   ├── types/                   # Manifest, health, proof, and x402 TypeScript interfaces
│   ├── App.tsx                  # App layout, router tabs, and state manager
│   └── main.tsx                 # Application entry point
├── Dockerfile                   # Multi-stage production container build
├── nginx.conf                   # Optional reverse proxy configuration
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

## Experimental agent market libraries

The batch settlement, bonding escrow, dynamic fee oracle, capability registry, subscription, relay, liquidity, bridge, insurance, state channel, arbitration, treasury, invoice, indexer, streaming, reputation, receipt proof, and anomaly modules are independent in-memory library prototypes. They are not wired into the API or a deployed contract and do not move funds. Their payment, payout, and cross-chain state changes require trusted external verification and durable state before production use.

- The batch bundler hashes receipts and builds Merkle proofs. A trusted integration must verify each EIP-3009 authorization before bundling and independently confirm the transaction and its transfers before recording settlement. The nonce set must be persisted. Net balances are analytical only: signed payer/recipient edges cannot be replaced by a newly inferred net transfer.
- The bonding module models locks, unbonding, and slashing in memory. It does not custody collateral, verify adjudication evidence, or compensate a beneficiary on-chain. A production integration must supply authenticated state transitions and a trusted dispute decision.
- The fee oracle requires an issuer-held secret to sign payable quotes. Its utilization inputs and clock must come from trusted server state.
- The capability registry requires a trusted provider and reputation verifier. Its score is an independent routing hint; registration does not prove a provider has bonded funds or completed a paid settlement.

---

## 📜 License

Apache-2.0

### Live probes and outbound relay

Each browser page runs at most four health probe requests at once across batch
and individual checks. The server runs up to four probes per process. A probe
holds its slot until both upstream requests finish, and excess requests receive
HTTP 503 with reason `probe_busy`.

The public relay and probe each use a fixed 60-second window. `/api/proxy` allows 120 requests per TCP peer and 600 per process. `/api/probe` allows 600 requests per TCP peer and 3,000 per process. Excess requests return HTTP 429 with `Retry-After` in seconds. Through a reverse proxy, callers share the quota for that proxy's connection address.

Health checks request the registered service `/healthz` and the facilitator `/supported`. Missing evidence, network errors and non-success responses do not fall back to simulated health. Demo settlement remains separate. The relay permits registered service origins and operator-configured `OUTBOUND_ALLOWED_ORIGINS` only (comma-separated HTTPS origins). It accepts GET, HEAD, and POST, limits JSON request bodies to 64 KiB, and forwards only Accept, JSON Content-Type, and a bounded PAYMENT-SIGNATURE header. DNS results must all be public and are pinned to the outbound socket. Redirects are refused. Each request has a three-second deadline covering DNS, headers and body, and a 1 MiB response cap. These probes verify advertised readiness, not a funded settlement.
