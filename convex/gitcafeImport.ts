"use node";

import { v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { analyzeRewrite } from "../shared/sql3vl";
import { extractSqlFromDocument } from "../shared/sqlExtract";
import { normalizeGitCafeUrl } from "../shared/partnerHelpers";

export const importFromGitCafe = action({
  args: {
    workspaceId: v.id("workspaces"),
    url: v.string(),
  },
  handler: async (ctx, args) => {
    const limit = await ctx.runMutation(internal.workspaces.consumeRateLimitInternal, {
      name: "gitcafeImport",
    });
    if (!limit.ok) {
      return {
        provider: "gitcafe",
        status: "rate_limited",
        extractedStatements: 0,
        brokenRewrites: 0,
        note: "Git Cafe rate limit active; retry in a few seconds.",
      };
    }

    const target = normalizeGitCafeUrl(args.url);
    const t0 = Date.now();
    const resp = await fetch(target.fetchUrl, {
      headers: {
        Accept: "text/markdown, text/plain;q=0.9, */*;q=0.5",
        "User-Agent": "NullWitness/0.2 (Build Break SQL 3VL Verifier)",
      },
    });
    const elapsedMs = Date.now() - t0;

    if (!resp.ok) {
      const note = `Git Cafe returned HTTP ${resp.status} for ${target.fetchUrl}.`;
      await ctx.runMutation(internal.workspaces.recordWatchRunInternal, {
        workspaceId: args.workspaceId,
        url: target.displayUrl,
        extractedStatements: 0,
        brokenRewrites: 0,
        provider: "gitcafe",
        status: "http_error",
        note,
      });
      return {
        provider: "gitcafe",
        status: "http_error",
        extractedStatements: 0,
        brokenRewrites: 0,
        elapsedMs,
        note,
      };
    }

    const body = await resp.text();
    const { ddl, selects } = extractSqlFromDocument(body);
    let brokenRewrites = 0;
    const originalSql = selects[0];
    const rewriteSql = selects[1];

    if (originalSql && rewriteSql) {
      const check = analyzeRewrite(ddl, originalSql, rewriteSql);
      if (check.status === "counterexample") brokenRewrites = 1;
    }

    const extractedStatements =
      (ddl ? ddl.split(/CREATE\s+TABLE/i).length - 1 : 0) + selects.length;

    const note =
      selects.length >= 2
        ? `Git Cafe (${target.kind}, ${body.length.toLocaleString()} bytes in ${elapsedMs} ms) extracted ${selects.length} SELECT queries${ddl ? " + DDL" : ""} from ${target.fetchUrl}.`
        : selects.length === 1
          ? `Git Cafe (${target.kind}, ${elapsedMs} ms) found 1 SELECT statement; pair with a candidate rewrite.`
          : `Git Cafe (${target.kind}, ${body.length.toLocaleString()} bytes in ${elapsedMs} ms) fetched ${target.fetchUrl} (HTTP 200), no SQL blocks in that page.`;

    await ctx.runMutation(internal.workspaces.recordWatchRunInternal, {
      workspaceId: args.workspaceId,
      url: target.displayUrl,
      extractedStatements,
      brokenRewrites,
      provider: "gitcafe",
      status: extractedStatements > 0 ? "ok" : "fetched_no_sql",
      note,
      ddl: ddl || undefined,
      originalSql,
      rewriteSql,
    });

    return {
      provider: "gitcafe",
      status: extractedStatements > 0 ? "ok" : "fetched_no_sql",
      fetchUrl: target.fetchUrl,
      kind: target.kind,
      bytes: body.length,
      extractedStatements,
      brokenRewrites,
      elapsedMs,
      note,
    };
  },
});
