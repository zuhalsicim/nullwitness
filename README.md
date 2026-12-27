# NullWitness

NullWitness is a live SQL three-valued logic (`TRUE` / `FALSE` / `UNKNOWN`) counterexample workbench built for [Build Break](https://buildbreak.sh/).

- **Live App:** https://zuhalsicimkaradavut.com/nullwitness/
- **Demo Video (1:01):** https://youtu.be/rGOULKCEPDA
- **Build Log:** [`hackathon.md`](./hackathon.md)

Given a table schema (`CREATE TABLE` with `NOT NULL` and `CHECK (... IS NOT NULL)` constraints), an original SQL query, and a candidate rewrite, NullWitness searches minimal finite database instances containing `NULL` values to find the smallest concrete table where the two queries return different rows. When a rewrite holds only because of a `NOT NULL` constraint, it checks sensitivity by relaxing each constraint one by one.

## Build Break Stack

- **Convex**: Realtime shared workspaces, full-text search index, mutation and action pipelines, scheduled repair jobs, 6-hour drift-check cron, `sandboxRuns` persistence, and a public HTTP webhook (`POST /api/verify`, `GET /api/health`).
- **Daytona (`@daytona/sdk`)**: Spins up an ephemeral, network-isolated Python sandbox in the `eu` region (`convex/daytonaVerify.ts`), loads the witness DDL and concrete `NULL` rows into real SQLite, runs both queries, and displays the actual returned rows side-by-side next to the 3VL verdict before deleting the sandbox.
- **Mastra (`@mastra/core`)**: Two-step repair workflow (`convex/mastraRepair.ts`) that diagnoses the violated 3VL rule, proposes guarded SQL rewrites (`NOT EXISTS`, `IS NOT NULL` subquery guards, `IS DISTINCT FROM`, `COUNT(*)`, `UNION`, `LEFT JOIN ... ON`), and re-verifies each candidate against the witness engine.
- **Firecrawl (`@mendable/firecrawl-js`)**: Scrapes public SQL migration docs or raw repository pages inside a Convex Node action (`convex/firecrawlImport.ts`), extracts `CREATE TABLE` and `SELECT` blocks, and checks candidate rewrites automatically.
- **Sentry (`@sentry/react`)**: Client error boundary, breadcrumbs, and browser tracing wired in `src/main.tsx`.

## Local Development

```bash
npm install
npm test
npx convex dev
npm run dev
```

Copy `.env.example` to `.env.local` and set `VITE_CONVEX_URL` (and optionally `VITE_SENTRY_DSN`). Set `DAYTONA_API_KEY` (and optionally `DAYTONA_TARGET`, default `eu`) in your Convex deployment environment to enable live Daytona SQL sandbox execution, and `FIRECRAWL_API_KEY` to enable Firecrawl scraping.
