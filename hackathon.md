# Hackathon log

- **Project:** NullWitness
- **Event:** Build Break
- **What it does:** Realtime SQL three-valued logic counterexample workbench that finds minimal concrete NULL tables breaking SQL rewrites, runs witnesses in live SQLite sandboxes, streams agent telemetry to Photon Insights, renders JS-heavy SQL docs with Anchor Browser, and verifies the live web UI with Revyl.
- **Live app:** https://zuhalsicimkaradavut.com/nullwitness/
- **Repo:** https://github.com/zuhalsicim/nullwitness
- **Frontend:** Other
- **Convex deployment:** https://dapper-avocet-906.convex.cloud
- **Components:** none
- **Partner stack:** convex, daytona, photon, anchorbrowser, firecrawl, mastra, revyl, sentry
- **Convex features:** schema, tables, indexes, full-text search, queries, mutations, actions, HTTP actions, crons, scheduled functions, realtime queries
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-26T12:24:48Z
- **Last updated:** 2026-12-27T11:39:00Z

## Partner evidence

- **Convex:** schema, tables, indexes, full-text search, queries, mutations, actions, HTTP actions (`/api/verify`, `/api/photon`, `/api/health`), scheduled repair and telemetry jobs, 6-hour watch cron, `sandboxRuns` and `photonRuns` persistence, and realtime client queries (`convex/schema.ts`, `convex/workspaces.ts`, `convex/daytonaVerify.ts`, `convex/photonTelemetry.ts`, `convex/anchorImport.ts`, `convex/http.ts`, `convex/crons.ts`, `src/main.tsx`, `src/App.tsx`)
- **Daytona:** spins up an ephemeral, network-isolated Python sandbox in the `eu` region via `@daytona/sdk`, executes the witness DDL, concrete NULL row `INSERT` statements, and both SQL queries inside real SQLite, streams the actual returned rows back into Convex `sandboxRuns`, and deletes the sandbox in a `finally` block (`convex/daytonaVerify.ts`, `shared/daytonaScript.ts`, `shared/daytonaScript.test.ts`, `src/App.tsx`)
- **Photon:** integrates `@photon-ai/api` (`2026-07-01`) with live project verification (`photon.projects.get`, `photon.projects.listSpaces`), streams GenAI OpenTelemetry OTLP traces (`invoke_agent` + `execute_tool`) for manual, Mastra, Daytona, and webhook runs into Photon Insights (`api.photon.codes/v1/projects/{projectId}/insights/otel/v1/traces`), persists `photonRuns` in Convex, and exposes `POST /api/photon` with Standard Webhooks verification (`parseWebhook`) for interactive SQL checks (`convex/photonTelemetry.ts`, `shared/photonOtlp.ts`, `shared/photonOtlp.test.ts`, `convex/http.ts`, `src/App.tsx`)
- **Anchor Browser:** calls Anchor Browser's cloud Chromium Web Unlocker API (`api.anchorbrowser.io/v1/tools/fetch/webpage`, `ANCHORBROWSER_API_KEY`) inside a rate-limited Convex Node action to render JS-heavy SQL documentation or PR pages, extracts DDL and `SELECT` blocks from rendered HTML `<pre>`/`<code>` elements, verifies equivalence automatically, and logs `anchorbrowser` runs in `watchRuns` (`convex/anchorImport.ts`, `shared/sqlExtract.ts`, `shared/sqlExtract.test.ts`, `src/App.tsx`, `package.json`)
- **Firecrawl:** scrapes public SQL documentation and raw repository URLs in a Convex Node action when `FIRECRAWL_API_KEY` is configured, with a direct-fetch fallback otherwise (`convex/firecrawlImport.ts`, `shared/sqlExtract.ts`, `src/App.tsx`)
- **Mastra:** two-step `@mastra/core` workflow (`diagnose-3vl-counterexample` -> `synthesize-and-verify-guards`) that diagnoses broken SQL rewrites, machine-verifies guarded replacements, and schedules Photon Insights telemetry traces (`convex/mastraRepair.ts`, `src/App.tsx`)
- **Revyl:** checks in `@revyl/verify` configuration (`verify.config.ts`, pinned to Revyl web app `64c3023b-c789-4a00-a5d6-eeff0c90519d`) and a natural-language cloud browser verification script (`.revyl/nullwitness.verify.mts`, `npm run verify:revyl`), with a passing 4-step live cloud browser verification run (`NullWitness Daytona Verification`, `1m 6s`, 4/4 steps passed at `https://app.revyl.ai/sessions/7d1556a1-17a3-4009-84f7-ab51d6a95157`) validating the live NullWitness workbench, counterexample witness table, and Daytona SQLite divergence output (`verify.config.ts`, `.revyl/nullwitness.verify.mts`, `package.json`)
- **Sentry:** client `ErrorBoundary`, breadcrumbs, exception capture, and browser tracing active in production builds via `VITE_SENTRY_DSN` (`src/main.tsx`, `src/App.tsx`, `.github/workflows/ci-and-pages.yml`)

## Log

### 2026-12-26 - 1a82124
Built the Kleene three-valued logic (`TRUE`, `FALSE`, `UNKNOWN`) SQL parser, bounded finite counterexample finder, `NOT NULL` constraint-sensitivity analyzer, and guarded rewrite verifier (`shared/sql3vl.ts`, `shared/presets.ts`, `shared/sql3vl.test.ts`; 7/7 tests passing). Deployed the Convex production backend (`https://dapper-avocet-906.convex.cloud`) with `workspaces`, `analyses`, `repairs`, and `watchRuns` tables, full-text workspace search, realtime `useQuery` UI, `POST /api/verify` and `GET /api/health` HTTP actions, scheduled Mastra repair jobs, Firecrawl URL import with a 6-hour drift-check cron, and Sentry client instrumentation (`convex/schema.ts`, `convex/workspaces.ts`, `convex/mastraRepair.ts`, `convex/firecrawlImport.ts`, `convex/http.ts`, `convex/crons.ts`, `src/main.tsx`, `src/App.tsx`). Verified live production `/api/health`, `/api/verify`, and `mastraRepair:runRepair` runs against the seeded `not-in-null-trap` workspace, and configured GitHub Actions CI + GitHub Pages deployment (`.github/workflows/ci-and-pages.yml`).

### 2026-12-26
Wired `VITE_SENTRY_DSN` into the GitHub Actions Pages production build (`.github/workflows/ci-and-pages.yml`) so live browser tracing spans, breadcrumbs, and `ErrorBoundary` diagnostics report directly from `https://zuhalsicimkaradavut.com/nullwitness/` alongside the live Convex backend.

## Week 3 changes

### 2026-12-27
Added live SQL witness execution in ephemeral Daytona sandboxes (`@daytona/sdk`) backed by a new `sandboxRuns` table in Convex (`convex/daytonaVerify.ts`, `shared/daytonaScript.ts`, `shared/daytonaScript.test.ts`, `convex/schema.ts`, `convex/workspaces.ts`, `src/App.tsx`). Clicking "Verify in Daytona Sandbox" runs the schema DDL, concrete NULL witness rows, and both queries inside a real network-isolated SQLite engine and displays the actual returned rows side-by-side next to the three-valued logic verdict, confirming whether the real database agrees with the counterexample.

### 2026-12-27 (Partner Perks Upgrade: Photon, Anchor Browser, Revyl)
Expanded NullWitness across the remaining Build Break partner perks (`18/18` Vitest tests passing and deployed live to `dapper-avocet-906.convex.cloud`):
- **Photon (`@photon-ai/api`):** added `convex/photonTelemetry.ts`, `shared/photonOtlp.ts`, `photonRuns` table, automatic OTLP GenAI trace streaming to Photon Insights from Daytona and Mastra runs, an "Emit Photon Trace" control in the UI, and a `POST /api/photon` Standard Webhooks endpoint (`parseWebhook`) for interactive SQL verification. Verified live on production with `POST /api/photon` (`counterexample` + guarded repair returned) and `photonTelemetry:emitRunTrace` (`HTTP 200` ingested into Photon Insights).
- **Anchor Browser (`anchorbrowser`):** added `convex/anchorImport.ts` and shared HTML/Markdown SQL extraction (`shared/sqlExtract.ts`) calling `api.anchorbrowser.io/v1/tools/fetch/webpage` so users can render JS-heavy docs or PR pages in cloud Chromium right beside Firecrawl (`ANCHORBROWSER_API_KEY`).
- **Revyl (`@revyl/verify`):** added `verify.config.ts`, `.revyl/nullwitness.verify.mts`, and `npm run verify:revyl` to run natural-language cloud browser verification against the live NullWitness web UI.
