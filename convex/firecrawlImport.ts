"use node";

import { v } from "convex/values";
import FirecrawlApp from "@mendable/firecrawl-js";
import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { analyzeRewrite } from "../shared/sql3vl";

function extractSqlBlocks(markdown: string): {
  ddl: string;
  selects: string[];
} {
  const blocks: string[] = [];
  const fenceRe = /```(?:sql|postgresql|postgres|sqlite)?\s*\n([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(markdown)) !== null) {
    blocks.push(m[1]);
  }
  const source = blocks.length > 0 ? blocks.join("\n;\n") : markdown;
  const statements = source
    .split(/;\s*(?:\n|$)/)
    .map((s) => s.trim())
    .filter((s) => s.length > 8);

  const ddls = statements.filter((s) => /\bCREATE\s+TABLE\b/i.test(s));
  const selects = statements.filter((s) => /^\s*SELECT\b/i.test(s));

  return {
    ddl: ddls.map((d) => `${d};`).join("\n\n"),
    selects: selects.map((s) => `${s};`),
  };
}

async function scrapePageMarkdown(url: string): Promise<{ markdown: string; provider: string }> {
  const apiKey = process.env.FIRECRAWL_API_KEY;
  if (apiKey) {
    const app = new FirecrawlApp({ apiKey });
    const response = await app.scrapeUrl(url, { formats: ["markdown"] });
    if (response.success && response.markdown) {
      return { markdown: response.markdown, provider: "firecrawl" };
    }
    throw new Error(
      `Firecrawl scrape failed: ${"error" in response ? String(response.error) : "unknown error"}`,
    );
  }

  // Fallback direct fetch when FIRECRAWL_API_KEY is not configured in local dev
  const res = await fetch(url, {
    headers: { "User-Agent": "NullWitness/0.1 (Build Break SQL Verifier)" },
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return { markdown: await res.text(), provider: "direct-fetch-fallback" };
}

export const importFromUrl = action({
  args: {
    workspaceId: v.id("workspaces"),
    url: v.string(),
  },
  handler: async (ctx, args) => {
    const trimmed = args.url.trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      throw new Error("Only http:// and https:// URLs are supported.");
    }

    const { markdown, provider } = await scrapePageMarkdown(trimmed);
    const { ddl, selects } = extractSqlBlocks(markdown);

    let brokenRewrites = 0;
    const originalSql = selects[0];
    const rewriteSql = selects[1];

    if (originalSql && rewriteSql) {
      const check = analyzeRewrite(ddl, originalSql, rewriteSql);
      if (check.status === "counterexample") brokenRewrites = 1;
    }

    const extractedStatements = (ddl ? ddl.split(/CREATE\s+TABLE/i).length - 1 : 0) + selects.length;
    const note =
      selects.length >= 2
        ? `Imported ${selects.length} SELECT queries and ${ddl ? "DDL schema" : "inferred schema"} via ${provider}.`
        : selects.length === 1
          ? `Found 1 SELECT statement via ${provider}; pair it with a candidate rewrite to test equivalence.`
          : `Scraped page via ${provider}, but no CREATE TABLE or SELECT SQL blocks were detected.`;

    await ctx.runMutation(internal.workspaces.recordWatchRunInternal, {
      workspaceId: args.workspaceId,
      url: trimmed,
      extractedStatements,
      brokenRewrites,
      provider,
      status: extractedStatements > 0 ? "ok" : "no_sql_found",
      note,
      ddl: ddl || undefined,
      originalSql,
      rewriteSql,
    });

    return {
      provider,
      extractedStatements,
      brokenRewrites,
      note,
      ddl,
      originalSql,
      rewriteSql,
    };
  },
});

export const recheckWatchedWorkspaces = internalAction({
  args: {},
  handler: async (ctx) => {
    const watched = await ctx.runQuery(internal.workspaces.listWatchedWorkspacesInternal, {});
    let checked = 0;
    for (const ws of watched.slice(0, 5)) {
      if (!ws.watchedUrl) continue;
      try {
        const { markdown, provider } = await scrapePageMarkdown(ws.watchedUrl);
        const { ddl, selects } = extractSqlBlocks(markdown);
        const orig = selects[0] ?? ws.originalSql;
        const rew = selects[1] ?? ws.rewriteSql;
        const check = analyzeRewrite(ddl || ws.ddl, orig, rew);
        await ctx.runMutation(internal.workspaces.recordWatchRunInternal, {
          workspaceId: ws._id,
          url: ws.watchedUrl,
          extractedStatements: selects.length,
          brokenRewrites: check.status === "counterexample" ? 1 : 0,
          provider,
          status: "cron_ok",
          note: `Scheduled drift check via ${provider}: ${check.status}.`,
        });
        checked++;
      } catch (err) {
        await ctx.runMutation(internal.workspaces.recordWatchRunInternal, {
          workspaceId: ws._id,
          url: ws.watchedUrl,
          extractedStatements: 0,
          brokenRewrites: 0,
          provider: "firecrawl",
          status: "cron_error",
          note: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return { checked };
  },
});
