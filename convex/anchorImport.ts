"use node";

import { v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { analyzeRewrite } from "../shared/sql3vl";
import { extractSqlFromDocument } from "../shared/sqlExtract";

const ANCHOR_WEB_UNLOCKER_URL = "https://api.anchorbrowser.io/v1/tools/fetch/webpage";

export const renderAndImportUrl = action({
  args: {
    workspaceId: v.id("workspaces"),
    url: v.string(),
  },
  handler: async (ctx, args) => {
    const trimmed = args.url.trim();
    if (!/^https?:\/\//i.test(trimmed)) {
      throw new Error("Only http:// and https:// URLs are supported.");
    }

    const apiKey = process.env.ANCHORBROWSER_API_KEY?.trim();
    if (!apiKey) {
      const note =
        "ANCHORBROWSER_API_KEY is not configured on this Convex deployment. Redeem ANCHORBREAK100 at app.anchorbrowser.io and set ANCHORBROWSER_API_KEY to render JS-heavy SQL docs in Anchor Browser.";
      await ctx.runMutation(internal.workspaces.recordWatchRunInternal, {
        workspaceId: args.workspaceId,
        url: trimmed,
        extractedStatements: 0,
        brokenRewrites: 0,
        provider: "anchorbrowser",
        status: "not_configured",
        note,
      });
      return {
        provider: "anchorbrowser",
        status: "not_configured",
        extractedStatements: 0,
        brokenRewrites: 0,
        note,
      };
    }

    const now = Date.now();
    const recent = await ctx.runQuery(internal.workspaces.countRecentWatchRunsInternal, {
      workspaceId: args.workspaceId,
      sinceMs: now - 20_000,
      globalSinceMs: now - 60 * 60 * 1000,
    });
    if (recent.workspaceRecent > 0) {
      throw new Error(
        "Rate limit: please wait 20 seconds between Anchor Browser renders on this workspace.",
      );
    }
    if (recent.globalRecent >= 40) {
      throw new Error("Rate limit: hourly Anchor Browser render budget (40/hr) reached.");
    }

    const t0 = Date.now();
    const resp = await fetch(ANCHOR_WEB_UNLOCKER_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "anchor-api-key": apiKey,
      },
      body: JSON.stringify({ url: trimmed }),
    });

    if (!resp.ok) {
      const errText = (await resp.text()).slice(0, 200);
      const note = `Anchor Browser returned HTTP ${resp.status}: ${errText}`;
      await ctx.runMutation(internal.workspaces.recordWatchRunInternal, {
        workspaceId: args.workspaceId,
        url: trimmed,
        extractedStatements: 0,
        brokenRewrites: 0,
        provider: "anchorbrowser",
        status: "http_error",
        note,
      });
      throw new Error(note);
    }

    const renderedHtml = await resp.text();
    const elapsedMs = Date.now() - t0;

    const { ddl, selects, format } = extractSqlFromDocument(renderedHtml);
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
        ? `Anchor Browser rendered ${renderedHtml.length.toLocaleString()} bytes (${format}, ${elapsedMs} ms) and extracted ${selects.length} SELECT queries${ddl ? " + DDL" : ""}.`
        : selects.length === 1
          ? `Anchor Browser rendered page (${elapsedMs} ms) and found 1 SELECT query; pair it with a candidate rewrite.`
          : `Anchor Browser rendered ${renderedHtml.length.toLocaleString()} bytes (${elapsedMs} ms), but no CREATE TABLE or SELECT SQL blocks were detected.`;

    await ctx.runMutation(internal.workspaces.recordWatchRunInternal, {
      workspaceId: args.workspaceId,
      url: trimmed,
      extractedStatements,
      brokenRewrites,
      provider: "anchorbrowser",
      status: extractedStatements > 0 ? "ok" : "no_sql_found",
      note,
      ddl: ddl || undefined,
      originalSql,
      rewriteSql,
    });

    return {
      provider: "anchorbrowser",
      status: extractedStatements > 0 ? "ok" : "no_sql_found",
      extractedStatements,
      brokenRewrites,
      elapsedMs,
      note,
      ddl,
      originalSql,
      rewriteSql,
    };
  },
});
