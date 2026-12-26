# Hackathon log

- **Project:** NullWitness
- **Event:** Build Break
- **What it does:** Realtime SQL three-valued logic counterexample workbench that finds minimal concrete NULL tables breaking SQL rewrites and verifies guarded repairs.
- **Live app:** https://zuhalsicimkaradavut.com/nullwitness/
- **Repo:** https://github.com/zuhalsicim/nullwitness
- **Frontend:** Other
- **Convex deployment:** https://dapper-avocet-906.convex.cloud
- **Components:** none
- **Partner stack:** convex, firecrawl, mastra, sentry
- **Convex features:** schema, tables, indexes, full-text search, queries, mutations, actions, HTTP actions, crons, scheduled functions, realtime queries
- **Auth:** none
- **AI models:** none
- **Started:** 2026-12-26T12:24:48Z
- **Last updated:** 2026-12-26T13:56:00Z

## Partner evidence

- **Convex:** schema, tables, indexes, full-text search, queries, mutations, actions, HTTP actions (`/api/verify`, `/api/health`), scheduled repair jobs, 6-hour watch cron, and realtime client queries (`convex/schema.ts`, `convex/workspaces.ts`, `convex/http.ts`, `convex/crons.ts`, `src/main.tsx`, `src/App.tsx`)
- **Firecrawl:** scrapes public SQL documentation and raw repository URLs in a Convex Node action when `FIRECRAWL_API_KEY` is configured, with a direct-fetch fallback otherwise (`convex/firecrawlImport.ts`, `src/App.tsx`)
- **Mastra:** two-step `@mastra/core` workflow (`diagnose-3vl-counterexample` -> `synthesize-and-verify-guards`) that diagnoses broken SQL rewrites and machine-verifies guarded replacements (`convex/mastraRepair.ts`, `src/App.tsx`)
- **Sentry:** client `ErrorBoundary`, breadcrumbs, exception capture, and browser tracing active in production builds via `VITE_SENTRY_DSN` (`src/main.tsx`, `src/App.tsx`, `.github/workflows/ci-and-pages.yml`)

## Log

### 2026-12-26 - 1a82124
Built the Kleene three-valued logic (`TRUE`, `FALSE`, `UNKNOWN`) SQL parser, bounded finite counterexample finder, `NOT NULL` constraint-sensitivity analyzer, and guarded rewrite verifier (`shared/sql3vl.ts`, `shared/presets.ts`, `shared/sql3vl.test.ts`; 7/7 tests passing). Deployed the Convex production backend (`https://dapper-avocet-906.convex.cloud`) with `workspaces`, `analyses`, `repairs`, and `watchRuns` tables, full-text workspace search, realtime `useQuery` UI, `POST /api/verify` and `GET /api/health` HTTP actions, scheduled Mastra repair jobs, Firecrawl URL import with a 6-hour drift-check cron, and Sentry client instrumentation (`convex/schema.ts`, `convex/workspaces.ts`, `convex/mastraRepair.ts`, `convex/firecrawlImport.ts`, `convex/http.ts`, `convex/crons.ts`, `src/main.tsx`, `src/App.tsx`). Verified live production `/api/health`, `/api/verify`, and `mastraRepair:runRepair` runs against the seeded `not-in-null-trap` workspace, and configured GitHub Actions CI + GitHub Pages deployment (`.github/workflows/ci-and-pages.yml`).

### 2026-12-26
Wired `VITE_SENTRY_DSN` into the GitHub Actions Pages production build (`.github/workflows/ci-and-pages.yml`) so live browser tracing spans, breadcrumbs, and `ErrorBoundary` diagnostics report directly from `https://zuhalsicimkaradavut.com/nullwitness/` alongside the live Convex backend.
