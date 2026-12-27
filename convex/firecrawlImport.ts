"use node";

import { v } from "convex/values";
import Firecrawl from "@mendable/firecrawl-js";
import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { analyzeRewrite } from "../shared/sql3vl";
import { extractSqlFromDocument } from "../shared/sqlExtract";

function extractSqlBlocks(markdown: string): {
  ddl: string;
  selects: string[];
} {
  const { ddl, selects } = extractSqlFromDocument(markdown);
  return { ddl, selects };
}

async function scrapePageMarkdown(url: string): Promise<{ markdown: string; provider: string }> {
  const apiKey = process.env.FIRECRAWL_API_KEY?.trim();
  if (apiKey) {
    const app = new Firecrawl({ apiKey });
    const response = (await app.scrape(url, { formats: ["markdown"], maxAge: 0 })) as {
      markdown?: string;
      data?: { markdown?: string };
      error?: string;
    };
    const markdown = response?.markdown ?? response?.data?.markdown;
    if (markdown) {
      return { markdown, provider: "firecrawl" };
    }
    throw new Error(`Firecrawl scrape returned no markdown: ${response?.error ?? "empty response"}`);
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
