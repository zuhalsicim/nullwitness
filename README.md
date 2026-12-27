# NullWitness

NullWitness is a live SQL three-valued logic (`TRUE` / `FALSE` / `UNKNOWN`) counterexample workbench built for [Build Break](https://buildbreak.sh/).

- **Live App:** https://zuhalsicimkaradavut.com/nullwitness/
- **Demo Video (1:01):** https://youtu.be/rGOULKCEPDA
- **Build Log:** [`hackathon.md`](./hackathon.md)

Paste any SQL schema (`CREATE TABLE` with `NOT NULL` and `CHECK (... IS NOT NULL)` constraints), an original SQL query, and a candidate rewrite. NullWitness finds the smallest concrete `NULL` database table where the two queries return different rows, proves the divergence inside a live ephemeral Daytona SQLite sandbox, synthesizes machine-verified guarded SQL fixes via Mastra, narrates a spoken diagnostic brief via AssemblyAI into Convex File Storage, recalls past 3VL bugs via Supermemory, and builds schema-validated GitHub PR audit comments via Composio — with zero sign-up required.

## Sample SQL Rewrite (Firecrawl / CLI Import Target)

```sql
CREATE TABLE orders (
  id INT NOT NULL,
  customer_id INT NOT NULL
);
CREATE TABLE blocked (
  id INT
);

SELECT o.id
FROM orders o
WHERE NOT EXISTS (
  SELECT 1 FROM blocked b WHERE b.id = o.customer_id
);

SELECT o.id
FROM orders o
WHERE o.customer_id NOT IN (
  SELECT b.id FROM blocked b
);
```

## Build Break Stack (14 Live-Verified Partners)

- **Convex (`convex` + `@convex-dev/rate-limiter`)**: Realtime shared workspaces, full-text search index, registered `@convex-dev/rate-limiter` component (`convex/convex.config.ts`, `convex/rateLimits.ts`), Convex File Storage for spoken WAV briefs, 6-hour drift-check cron, scheduled repair & telemetry jobs, and public HTTP actions (`POST /api/verify`, `POST /api/photon`, `GET /api/workos/login`, `GET /api/workos/callback`, `GET /api/health`).
- **Daytona (`@daytona/sdk`)**: Spins up an ephemeral, network-isolated Python sandbox in the `eu` region (`convex/daytonaVerify.ts`), executes witness DDL, concrete `NULL` rows, and both SQL queries inside real SQLite, displays actual returned rows side-by-side next to the 3VL verdict, and deletes the sandbox in a `finally` block.
- **Photon (`@photon-ai/api`)**: Streams GenAI OpenTelemetry traces (`invoke_agent` + `execute_tool`) into Photon Insights (`HTTP 200`, visible under Agent Runs) for Daytona, Mastra, manual, and webhook runs (`convex/photonTelemetry.ts`), verifies live project state via `@photon-ai/api/2026-07-01`, and registers a live Standard Webhooks destination (`POST /api/photon` verified `HTTP 200` on signed `webhook.ping`).
- **Firecrawl (`@mendable/firecrawl-js`)**: Scrapes public SQL migration docs and raw repository pages via Firecrawl v4 `scrape()` inside a Convex Node action (`convex/firecrawlImport.ts`), extracts `CREATE TABLE` and `SELECT` blocks, and checks equivalence automatically.
- **Mastra (`@mastra/core`)**: Two-step repair workflow (`convex/mastraRepair.ts`) that diagnoses the violated 3VL rule, proposes guarded SQL rewrites (`NOT EXISTS`, `IS NOT NULL` subquery guards, `IS DISTINCT FROM`, `COUNT(*)`, `UNION`, `LEFT JOIN ... ON`), and re-verifies each candidate against the witness engine.
- **AssemblyAI (`assemblyai`)**: Synthesizes spoken diagnostic walkthroughs via `assemblyai-tts-1-1` (`convex/assemblyaiBrief.ts`), wraps PCM16 bytes in a standard RIFF/WAVE header (`shared/partnerHelpers.ts`), stores playable WAV audio in Convex File Storage, and plays it inline.
- **Supermemory (`supermemory`)**: Indexes verified SQL 3VL failure modes and guarded fixes into namespace `nullwitness-sql-3vl` and semantically recalls related past bugs with similarity scores (`convex/supermemoryRecall.ts`).
- **Composio (`@composio/core`)**: Fetches live GitHub tool schemas (`GITHUB_CREATE_AN_ISSUE_COMMENT`, `GITHUB_CREATE_A_PULL_REQUEST`) from Composio (`convex/composioAction.ts`) with Composio Instant enabled and compiles schema-ready PR audit comment payloads containing the minimal NULL counterexample and verified SQL guard.
- **Treg (`treg.to`)**: Calls Treg's smart-routed tool catalog (`POST https://treg.to/call/treg.web.search` with `X-Treg-Token` and `X-Treg-Route-Max-Cost: 0.01`, `convex/tregSearch.ts`) to retrieve live authoritative PostgreSQL / SQLite documentation citations explaining each detected 3VL NULL trap, persisted in `tregRuns`.
- **WorkOS (`@workos-inc/node`)**: Optional AuthKit sign-in and live organization verification (`convex/workosAuth.ts`, `/api/workos/login`, `/api/workos/callback`, verified end-to-end with live OAuth callback into `workosSessions`) while keeping the public workbench 100% open with zero sign-in friction.
- **Git Cafe (`git.cafe`)**: Fetches native Markdown files (`?format=markdown`), repository indexes (`llms.txt`), and pull-request diffs (`diffs.md`) directly from `https://git.cafe` without auth (`convex/gitcafeImport.ts`) and extracts SQL rewrites for 3VL verification.
- **Revyl (`@revyl/verify`)**: Cloud browser end-to-end verification suite (`verify.config.ts`, `.revyl/nullwitness.verify.mts`, `npm run verify:revyl`) pinned to Revyl web app `64c3023b-c789-4a00-a5d6-eeff0c90519d` with a passing 4-step cloud browser session.
- **Sentry (`@sentry/react`)**: Client error boundary, breadcrumbs, exception capture, and browser tracing active in production builds via `VITE_SENTRY_DSN` (`src/main.tsx`).
- **Entire (`.entire/settings.json`)**: Repository agent-session checkpointing enabled via Entire CLI (`entire enable --agent antigravity`, local-only session privacy configured).
- *(Optional Web Unlocker: `convex/anchorImport.ts` is also wired for `anchorbrowser` once `ANCHORBROWSER_API_KEY` is configured.)*

## Local Development

```bash
npm install
npm test
npx convex dev
npm run dev
```

Copy `.env.example` to `.env.local` and set `VITE_CONVEX_URL` (and optionally `VITE_SENTRY_DSN`). Configure partner API keys in Convex deployment environment variables (`npx convex env set KEY VALUE`).
