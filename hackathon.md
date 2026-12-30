# Hackathon log

- **Project:** NullWitness
- **Event:** Build Break
- **What it does:** Realtime SQL three-valued logic counterexample workbench on Convex: finds minimal concrete NULL tables breaking SQL rewrites, proves divergence in live Daytona SQLite sandboxes, synthesizes verified Mastra guards, narrates spoken diagnostic briefs with AssemblyAI into Convex File Storage, recalls past 3VL bugs with Supermemory, cites live SQL docs via Treg, prepares Composio GitHub remediation payloads, supports optional WorkOS AuthKit sign-in, imports SQL via Firecrawl and Git Cafe, streams OTLP traces and receives signed webhooks via Photon, tracks client diagnostics with Sentry, checkpoints agent work with Entire, and verifies the live UI with Revyl.
- **Live app:** https://zuhalsicimkaradavut.com/nullwitness/
- **Repo:** https://github.com/zuhalsicim/nullwitness
- **Frontend:** Other
- **Convex deployment:** https://dapper-avocet-906.convex.cloud
- **Components:** @convex-dev/rate-limiter
- **Partner stack:** convex, daytona, photon, firecrawl, mastra, revyl, sentry, assemblyai, supermemory, composio, workos, gitcafe, treg, entire, anchorbrowser
- **Convex features:** schema, tables, indexes, full-text search, queries, mutations, actions, HTTP actions, crons, scheduled functions, file storage, realtime queries, registered component
- **Auth:** WorkOS AuthKit (optional, public workbench remains no-login)
- **AI models:** assemblyai-tts-1-1
- **Started:** 2026-12-26T12:24:48Z
- **Last updated:** 2026-12-30T13:45:00Z

## Partner evidence

- **Convex:** schema, 11 tables (`workspaces`, `analyses`, `repairs`, `watchRuns`, `photonRuns`, `sandboxRuns`, `audioBriefs`, `memoryRuns`, `composioRuns`, `tregRuns`, `workosSessions`), indexes, full-text search, registered `@convex-dev/rate-limiter` component, Convex File Storage (`ctx.storage.store` / `ctx.storage.getUrl`), queries, mutations, Node actions, HTTP actions (`/api/verify`, `/api/photon`, `/api/workos/login`, `/api/workos/callback`, `/api/health`), scheduled repair/telemetry jobs, 6-hour drift cron, and realtime client subscriptions (`convex/convex.config.ts`, `convex/rateLimits.ts`, `convex/schema.ts`, `convex/workspaces.ts`, `convex/http.ts`, `convex/crons.ts`, `src/App.tsx`)
- **Daytona:** spins up an ephemeral, network-isolated Python sandbox in the `eu` region via `@daytona/sdk`, executes witness DDL, concrete NULL row `INSERT` statements, and both SQL queries inside real SQLite 3.46.1, persists returned rows in `sandboxRuns`, enforces cooldown gracefully via `@convex-dev/rate-limiter`, and deletes every sandbox in `finally` (`convex/daytonaVerify.ts`, `shared/daytonaScript.ts`, `shared/daytonaScript.test.ts`, `src/App.tsx`)
- **Photon:** integrates `@photon-ai/api` (`2026-07-01`) with live project verification (`photon.projects.get`, `photon.projects.listSpaces`), streams GenAI OpenTelemetry OTLP traces (`invoke_agent` + `execute_tool`, verified `HTTP 200` and visible under Photon Insights Agent Runs), persists `photonRuns`, and registers a live Standard Webhooks destination (`pho_whd_01mavt00z1e8mswfxe0xka4fj9`) delivering cryptographically signed events to `POST /api/photon` (verified `HTTP 200` on signed `webhook.ping`) (`convex/photonTelemetry.ts`, `shared/photonOtlp.ts`, `shared/photonOtlp.test.ts`, `convex/http.ts`, `src/App.tsx`)
- **Firecrawl:** live `@mendable/firecrawl-js` v4 `scrape(..., { formats: ["markdown"], maxAge: 0 })` integration using `FIRECRAWL_API_KEY` configured on production deployment `dapper-avocet-906.convex.cloud`, extracting `CREATE TABLE` and `SELECT` blocks into `watchRuns` with 6-hour scheduled re-checks (`convex/firecrawlImport.ts`, `convex/crons.ts`, `shared/sqlExtract.ts`, `src/App.tsx`)
- **Mastra:** two-step `@mastra/core` workflow (`diagnose-3vl-counterexample` -> `synthesize-and-verify-guards`) that diagnoses broken SQL rewrites, machine-verifies guarded replacements, and schedules Photon Insights traces (`convex/mastraRepair.ts`, `src/App.tsx`)
- **AssemblyAI:** live `assemblyai` SDK (`tts.synthesize` on `assemblyai-tts-1-1`) generating spoken 3VL diagnostic briefings, wrapped in a RIFF/WAVE header (`pcm16ToWav`), stored in Convex File Storage, and played inline via `<audio controls>` (`convex/assemblyaiBrief.ts`, `shared/partnerHelpers.ts`, `shared/partnerHelpers.test.ts`, `src/App.tsx`)
- **Supermemory:** live `supermemory` SDK indexing all verified SQL 3VL failure modes and guarded fixes into namespace `nullwitness-sql-3vl` (`sm.add`) and running semantic recall (`sm.search`, verified live with `similarity: 0.82`) persisted in `memoryRuns` (`convex/supermemoryRecall.ts`, `shared/partnerHelpers.ts`, `src/App.tsx`)
- **Composio:** live `@composio/core` SDK (with Composio Instant enabled on project `pr_PW0DgsRnrlId`) fetching live GitHub remediation tool schemas (`GITHUB_CREATE_AN_ISSUE_COMMENT`, `GITHUB_CREATE_A_PULL_REQUEST`) and compiling schema-ready PR audit comment payloads persisted in `composioRuns` (`convex/composioAction.ts`, `shared/partnerHelpers.ts`, `src/App.tsx`)
- **Treg:** live `treg.to` smart-routed tool catalog integration (`POST https://treg.to/call/treg.web.search` with `X-Treg-Token` and `X-Treg-Route-Max-Cost: 0.01`, rate-limited via `@convex-dev/rate-limiter`) fetching authoritative PostgreSQL / SQLite SQL 3VL documentation citations per workspace persisted in `tregRuns` (`convex/tregSearch.ts`, `shared/partnerHelpers.ts`, `shared/partnerHelpers.test.ts`, `src/App.tsx`)
- **WorkOS:** live `@workos-inc/node` SDK verifying staging organization connectivity (`organizations.listOrganizations`), generating AuthKit authorization URLs (`userManagement.getAuthorizationUrl`), and handling live end-to-end OAuth callback sessions (`/api/workos/login`, `/api/workos/callback`) into `workosSessions` without gating the public workbench (`convex/workosAuth.ts`, `convex/http.ts`, `src/App.tsx`)
- **Git Cafe:** native public Markdown / `llms.txt` / PR `diffs.md` SQL importer calling `https://git.cafe` directly (verified live `HTTP 200` on `https://git.cafe/theo/t3code/llms.txt`), extracting SQL blocks into `watchRuns` (`convex/gitcafeImport.ts`, `shared/partnerHelpers.ts`, `shared/partnerHelpers.test.ts`, `src/App.tsx`)
- **Revyl:** checks in `@revyl/verify` configuration (`verify.config.ts`, pinned to Revyl web app `64c3023b-c789-4a00-a5d6-eeff0c90519d`) and a natural-language cloud browser verification script (`.revyl/nullwitness.verify.mts`, `npm run verify:revyl`), with a passing 4-step live cloud browser verification run (`NullWitness Daytona Verification`, `1m 6s`, 4/4 steps passed at `https://app.revyl.ai/sessions/7d1556a1-17a3-4009-84f7-ab51d6a95157`) (`verify.config.ts`, `.revyl/nullwitness.verify.mts`, `package.json`)
- **Sentry:** client `ErrorBoundary`, breadcrumbs, exception capture, and browser tracing active in production builds via `VITE_SENTRY_DSN` (`src/main.tsx`, `src/App.tsx`, `.github/workflows/ci-and-pages.yml`)
- **Entire:** initialized with Entire CLI (`entire enable --agent antigravity`), committing `.entire/settings.json`, `.entire/.gitignore`, and `.agents/hooks.json` with local-only push privacy (`.entire/settings.json`, `.agents/hooks.json`)
- **Anchor Browser:** live Web Unlocker (`POST https://api.anchorbrowser.io/v1/tools/fetch/webpage` with `ANCHORBROWSER_API_KEY` configured on production `dapper-avocet-906.convex.cloud`), verified live rendering `279,020` bytes in `2,397 ms` and extracting `CREATE TABLE` DDL + `2` `SELECT` queries (`status: "ok"`, `brokenRewrites: 1`) persisted into `watchRuns` (`convex/anchorImport.ts`, `src/App.tsx`)

## Log

### 2026-12-26 - 1a82124
Built the Kleene three-valued logic (`TRUE`, `FALSE`, `UNKNOWN`) SQL parser, bounded finite counterexample finder, `NOT NULL` constraint-sensitivity analyzer, and guarded rewrite verifier (`shared/sql3vl.ts`, `shared/presets.ts`, `shared/sql3vl.test.ts`; 7/7 tests passing). Deployed the Convex production backend (`https://dapper-avocet-906.convex.cloud`) with `workspaces`, `analyses`, `repairs`, and `watchRuns` tables, full-text workspace search, realtime `useQuery` UI, `POST /api/verify` and `GET /api/health` HTTP actions, scheduled Mastra repair jobs, Firecrawl URL import with a 6-hour drift-check cron, and Sentry client instrumentation (`convex/schema.ts`, `convex/workspaces.ts`, `convex/mastraRepair.ts`, `convex/firecrawlImport.ts`, `convex/http.ts`, `convex/crons.ts`, `src/main.tsx`, `src/App.tsx`). Verified live production `/api/health`, `/api/verify`, and `mastraRepair:runRepair` runs against the seeded `not-in-null-trap` workspace, and configured GitHub Actions CI + GitHub Pages deployment (`.github/workflows/ci-and-pages.yml`).

### 2026-12-26 - 56e3096
Wired `VITE_SENTRY_DSN` into the GitHub Actions Pages production build (`.github/workflows/ci-and-pages.yml`) so live browser tracing spans, breadcrumbs, and `ErrorBoundary` diagnostics report directly from `https://zuhalsicimkaradavut.com/nullwitness/` alongside the live Convex backend.

### 2026-12-27 - 2e50bf6
Added live SQL witness execution in ephemeral Daytona sandboxes (`@daytona/sdk`) backed by a new `sandboxRuns` table in Convex (`convex/daytonaVerify.ts`, `shared/daytonaScript.ts`, `shared/daytonaScript.test.ts`, `convex/schema.ts`, `convex/workspaces.ts`, `src/App.tsx`). Clicking "Verify in Daytona Sandbox" runs the schema DDL, concrete NULL witness rows, and both queries inside a real network-isolated SQLite engine and displays the actual returned rows side-by-side next to the three-valued logic verdict.

### 2026-12-27 - 01a4b8a
Integrated Photon Insights (`@photon-ai/api` OTLP GenAI traces + `POST /api/photon` Standard Webhooks), checked in Anchor Browser Web Unlocker (`convex/anchorImport.ts`), and added Revyl (`@revyl/verify`) cloud browser verification (`verify.config.ts`, `.revyl/nullwitness.verify.mts`), confirmed with a passing 4-step live cloud browser session against production.

### 2026-12-27 - fdacc8a
Upgraded NullWitness across 6 additional live-verified Build Break partners and hardened production stability (`21/21` Vitest tests passing, deployed live to `dapper-avocet-906.convex.cloud` and `https://zuhalsicimkaradavut.com/nullwitness/`):
- **Convex `@convex-dev/rate-limiter` + File Storage:** registered `@convex-dev/rate-limiter` in `convex/convex.config.ts` / `convex/rateLimits.ts`, eliminated uncaught cooldown `Server Error` exceptions in `convex/daytonaVerify.ts`, and stored synthesized WAV audio in Convex File Storage.
- **Firecrawl v4 live:** upgraded `convex/firecrawlImport.ts` to v4 `scrape(..., { formats: ["markdown"], maxAge: 0 })`, configured `FIRECRAWL_API_KEY` on production, and verified live extraction of `CREATE TABLE` DDL + 2 `SELECT` queries from `README.md`.
- **AssemblyAI (`assemblyai`):** added `convex/assemblyaiBrief.ts` + `pcm16ToWav` (`shared/partnerHelpers.ts`) synthesizing spoken 3VL diagnostic briefings via `assemblyai-tts-1-1` (`23.4s` WAV verified live on prod).
- **Supermemory (`supermemory`):** added `convex/supermemoryRecall.ts` indexing verified SQL 3VL failure modes into `nullwitness-sql-3vl` and recalling similar bugs (`similarity: 0.82` verified live on prod).
- **Composio (`@composio/core`):** added `convex/composioAction.ts` fetching live `GITHUB_CREATE_AN_ISSUE_COMMENT` and `GITHUB_CREATE_A_PULL_REQUEST` tool schemas and building schema-validated PR guard comments.
- **WorkOS (`@workos-inc/node`):** added `convex/workosAuth.ts` and `/api/workos/login` + `/api/workos/callback` HTTP routes for optional AuthKit sign-in with live staging org verification (`1` org reachable, redirect URI registered).
- **Git Cafe (`git.cafe`):** added `convex/gitcafeImport.ts` + `normalizeGitCafeUrl` fetching native `git.cafe` Markdown, `llms.txt`, and PR `diffs.md` endpoints (`HTTP 200` verified live).
- **Entire:** initialized `.entire/settings.json` and `.agents/hooks.json` with Entire CLI `0.14.1` (`--agent antigravity`, local-only session privacy).

### 2026-12-27 - ae24136+
Completed end-to-end production hardening across all 14 live partners:
- **Treg (`treg.to`):** added `convex/tregSearch.ts`, `tregRuns` table, `buildTregSqlDocsQuery` helper, and UI citations panel calling `POST https://treg.to/call/treg.web.search` (`X-Treg-Token`, `X-Treg-Route-Max-Cost: 0.01`) to cite live PostgreSQL / SQLite documentation for every SQL 3VL failure mode.
- **Photon signed webhooks:** registered destination `pho_whd_01mavt00z1e8mswfxe0xka4fj9` (`https://dapper-avocet-906.convex.site/api/photon`), configured `PHOTON_WEBHOOK_SECRET` on Convex production, and verified `HTTP 200` on a live cryptographically signed `webhook.ping` alongside live `Succeeded` Agent Runs in Photon Insights.
- **WorkOS AuthKit E2E:** completed a real OAuth sign-in round-trip through `/api/workos/login` -> WorkOS AuthKit -> `/api/workos/callback` -> `workosSessions` -> authenticated live UI header badge.
- **Supermemory multi-preset recall & Composio Instant:** indexed all 6 SQL 3VL preset counterexamples into `nullwitness-sql-3vl` and enabled Composio Instant on the project.

### 2026-12-30
Activated `ANCHORBROWSER_API_KEY` on Convex production deployment `dapper-avocet-906.convex.cloud` (using Build Break `ANCHORBREAK100` credits) and verified `anchorImport:renderAndImportUrl` live against `README.md` (`status: "ok"`, `279,020` rendered bytes in `2,397 ms`, extracted `2` `SELECT` queries + `DDL`, `brokenRewrites: 1`), bringing NullWitness to 15 live verified Build Break partners.
