"use node";

import { v } from "convex/values";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { buildTregSqlDocsQuery } from "../shared/partnerHelpers";

export interface TregCitation {
  title: string;
  url: string;
  snippet: string;
  source?: string;
}

export interface TregSearchResult {
  status: string;
  query: string;
  toolId: string;
  citations: TregCitation[];
  elapsedMs: number;
  note: string;
}

const TREG_TOOL_ID = "treg.web.search";

export const citeSqlDocs = action({
  args: {
    workspaceId: v.id("workspaces"),
  },
  handler: async (ctx, args): Promise<TregSearchResult> => {
    const started = Date.now();
    const ws = await ctx.runQuery(internal.workspaces.getWorkspaceInternal, {
      workspaceId: args.workspaceId,
    });
    if (!ws) throw new Error("Workspace not found.");

    const query = buildTregSqlDocsQuery({
      title: ws.title,
      violatedRule: ws.violatedRule,
      dialect: ws.dialect,
    });

    const token = process.env.TREG_TOKEN?.trim();
    if (!token) {
      return {
        status: "not_configured",
        query,
        toolId: TREG_TOOL_ID,
        citations: [],
        elapsedMs: Date.now() - started,
        note: "TREG_TOKEN is not configured on this Convex deployment.",
      };
    }

    const limit = await ctx.runMutation(internal.workspaces.consumeRateLimitInternal, {
      name: "tregSearch",
      key: String(args.workspaceId),
    });
    if (!limit.ok) {
      const waitSec = Math.max(1, Math.ceil((limit.retryAfter ?? 5000) / 1000));
      return {
        status: "rate_limited",
        query,
        toolId: TREG_TOOL_ID,
        citations: [],
        elapsedMs: Date.now() - started,
        note: `Treg rate limit reached; retry in ~${waitSec}s.`,
      };
    }

    const res = await fetch(`https://treg.to/call/${TREG_TOOL_ID}`, {
      method: "POST",
      headers: {
        "X-Treg-Token": token,
        "X-Treg-Route-Max-Cost": "0.01",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ q: query, num: 4 }),
    });

    const elapsedMs = Date.now() - started;
    if (!res.ok) {
      const bodyText = await res.text().catch(() => "");
      const note = `Treg ${TREG_TOOL_ID} returned HTTP ${res.status}${bodyText ? `: ${bodyText.slice(0, 120)}` : ""}`;
      await ctx.runMutation(internal.workspaces.recordTregRunInternal, {
        workspaceId: args.workspaceId,
        provider: "treg",
        toolId: TREG_TOOL_ID,
        query,
        citationsJson: "[]",
        resultCount: 0,
        elapsedMs,
        status: "error",
        note,
      });
      return {
        status: "error",
        query,
        toolId: TREG_TOOL_ID,
        citations: [],
        elapsedMs,
        note,
      };
    }

    const payload = (await res.json()) as {
      output?: { results?: Array<{ title?: string; url?: string; snippet?: string; source?: string }> };
      results?: Array<{ title?: string; url?: string; snippet?: string; source?: string }>;
    };
    const rawResults = payload.output?.results ?? payload.results ?? [];
    const citations: TregCitation[] = rawResults
      .filter((r) => r.url && r.title)
      .slice(0, 4)
      .map((r) => ({
        title: String(r.title).slice(0, 140),
        url: String(r.url),
        snippet: String(r.snippet ?? "").slice(0, 220),
        source: r.source ? String(r.source) : undefined,
      }));

    const note = `Treg (${TREG_TOOL_ID}) returned ${citations.length} SQL 3VL reference citation(s) in ${elapsedMs} ms.`;
    await ctx.runMutation(internal.workspaces.recordTregRunInternal, {
      workspaceId: args.workspaceId,
      provider: "treg",
      toolId: TREG_TOOL_ID,
      query,
      citationsJson: JSON.stringify(citations),
      resultCount: citations.length,
      elapsedMs,
      status: "ok",
      note,
    });

    return {
      status: "ok",
      query,
      toolId: TREG_TOOL_ID,
      citations,
      elapsedMs,
      note,
    };
  },
});
