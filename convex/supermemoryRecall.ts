"use node";

import { v } from "convex/values";
import { Supermemory } from "supermemory";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { analyzeRewrite, proposeGuardedRewrites } from "../shared/sql3vl";
import { buildSupermemoryDocument } from "../shared/partnerHelpers";

const DEFAULT_NAMESPACE = "nullwitness-sql-3vl";

export interface RememberResult {
  status: string;
  documentId?: string;
  namespace?: string;
  elapsedMs?: number;
  note: string;
}

export interface RecallMatch {
  id: string;
  snippet: string;
  similarity: number;
  slug?: string;
  rule?: string;
}

export interface RecallResult {
  status: string;
  namespace?: string;
  matches: RecallMatch[];
  elapsedMs?: number;
  note: string;
}

export const rememberWorkspace = action({
  args: {
    workspaceId: v.id("workspaces"),
  },
  handler: async (ctx, args): Promise<RememberResult> => {
    const apiKey = process.env.SUPERMEMORY_API_KEY?.trim();
    if (!apiKey) {
      return {
        status: "not_configured",
        note: "SUPERMEMORY_API_KEY is not configured on this Convex deployment.",
      };
    }

    const limit = await ctx.runMutation(internal.workspaces.consumeRateLimitInternal, {
      name: "supermemorySync",
    });
    if (!limit.ok) {
      return { status: "rate_limited", note: "Supermemory sync cooldown active; retry shortly." };
    }

    const ws = await ctx.runQuery(internal.workspaces.getWorkspaceInternal, {
      workspaceId: args.workspaceId,
    });
    if (!ws) {
      return { status: "not_found", note: "Workspace not found." };
    }

    const analysis = analyzeRewrite(ws.ddl, ws.originalSql, ws.rewriteSql);
    const repairs =
      analysis.status === "counterexample"
        ? proposeGuardedRewrites(ws.ddl, ws.originalSql, ws.rewriteSql)
        : [];
    const content = buildSupermemoryDocument({
      slug: ws.slug,
      title: ws.title,
      status: analysis.status,
      violatedRule: analysis.witness?.violatedRule,
      diffSummary: analysis.witness?.diffSummary,
      ddl: ws.ddl,
      originalSql: ws.originalSql,
      rewriteSql: ws.rewriteSql,
      guardSql: repairs[0]?.rewrittenSql,
    });

    const t0 = Date.now();
    const sm = new Supermemory({ apiKey });
    const added = await sm.add(DEFAULT_NAMESPACE, {
      content,
      metadata: {
        slug: ws.slug,
        status: analysis.status,
        rule: analysis.witness?.violatedRule ?? "bounded-equivalent",
      },
    });
    const elapsedMs = Date.now() - t0;
    const documentId = typeof added?.id === "string" ? added.id : "indexed";
    const note = `Indexed SQL 3VL pattern "${ws.title}" into Supermemory (${DEFAULT_NAMESPACE}, doc ${documentId}) in ${elapsedMs} ms.`;

    await ctx.runMutation(internal.workspaces.recordMemoryRunInternal, {
      workspaceId: args.workspaceId,
      provider: "supermemory",
      action: "remember",
      namespace: DEFAULT_NAMESPACE,
      documentId,
      matchCount: 0,
      elapsedMs,
      status: "indexed",
      note,
    });

    return { status: "indexed", documentId, namespace: DEFAULT_NAMESPACE, elapsedMs, note };
  },
});

export const recallSimilar = action({
  args: {
    workspaceId: v.id("workspaces"),
  },
  handler: async (ctx, args): Promise<RecallResult> => {
    const apiKey = process.env.SUPERMEMORY_API_KEY?.trim();
    if (!apiKey) {
      return {
        status: "not_configured",
        matches: [],
        note: "SUPERMEMORY_API_KEY is not configured on this Convex deployment.",
      };
    }

    const limit = await ctx.runMutation(internal.workspaces.consumeRateLimitInternal, {
      name: "supermemorySync",
    });
    if (!limit.ok) {
      return {
        status: "rate_limited",
        matches: [],
        note: "Supermemory search cooldown active; retry shortly.",
      };
    }

    const ws = await ctx.runQuery(internal.workspaces.getWorkspaceInternal, {
      workspaceId: args.workspaceId,
    });
    if (!ws) {
      return { status: "not_found", matches: [], note: "Workspace not found." };
    }

    const query = [ws.title, ws.violatedRule, ws.rewriteSql.slice(0, 180)]
      .filter(Boolean)
      .join(" — ");

    const t0 = Date.now();
    const sm = new Supermemory({ apiKey });
    const res = (await sm.search(DEFAULT_NAMESPACE, {
      query,
      limit: 4,
    })) as {
      results?: Array<{
        id?: string;
        chunk?: string;
        similarity?: number;
        metadata?: Record<string, unknown>;
      }>;
    };
    const elapsedMs = Date.now() - t0;

    const matches: RecallMatch[] = (res?.results ?? []).map((r) => ({
      id: r.id ?? "",
      snippet: (r.chunk ?? "").slice(0, 260),
      similarity: typeof r.similarity === "number" ? Number(r.similarity.toFixed(3)) : 0,
      slug: typeof r.metadata?.slug === "string" ? r.metadata.slug : undefined,
      rule: typeof r.metadata?.rule === "string" ? r.metadata.rule : undefined,
    }));

    const note =
      matches.length > 0
        ? `Supermemory recalled ${matches.length} related SQL 3VL pattern(s) (top similarity ${matches[0].similarity}) in ${elapsedMs} ms.`
        : `Supermemory searched ${DEFAULT_NAMESPACE} in ${elapsedMs} ms; save findings first to build recall history.`;

    await ctx.runMutation(internal.workspaces.recordMemoryRunInternal, {
      workspaceId: args.workspaceId,
      provider: "supermemory",
      action: "recall",
      namespace: DEFAULT_NAMESPACE,
      query,
      matchesJson: JSON.stringify(matches),
      matchCount: matches.length,
      elapsedMs,
      status: "recalled",
      note,
    });

    return {
      status: "recalled",
      namespace: DEFAULT_NAMESPACE,
      matches,
      elapsedMs,
      note,
    };
  },
});
