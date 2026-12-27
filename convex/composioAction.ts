"use node";

import { v } from "convex/values";
import { Composio } from "@composio/core";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { analyzeRewrite, proposeGuardedRewrites } from "../shared/sql3vl";
import { buildComposioGithubPayload } from "../shared/partnerHelpers";

const TARGET_TOOLS = [
  "GITHUB_CREATE_AN_ISSUE_COMMENT",
  "GITHUB_CREATE_A_PULL_REQUEST",
];

export const prepareRemediationTools = action({
  args: {
    workspaceId: v.id("workspaces"),
  },
  handler: async (ctx, args) => {
    const apiKey = process.env.COMPOSIO_API_KEY?.trim();
    if (!apiKey) {
      return {
        status: "not_configured",
        note: "COMPOSIO_API_KEY is not configured on this Convex deployment.",
      };
    }

    const limit = await ctx.runMutation(internal.workspaces.consumeRateLimitInternal, {
      name: "composioDiscover",
    });
    if (!limit.ok) {
      return {
        status: "rate_limited",
        note: "Composio tool-schema discovery cooldown active; using latest schema snapshot.",
      };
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
    const draftComment = buildComposioGithubPayload({
      slug: ws.slug,
      title: ws.title,
      status: analysis.status,
      violatedRule: analysis.witness?.violatedRule,
      diffSummary: analysis.witness?.diffSummary,
      originalSql: ws.originalSql,
      rewriteSql: ws.rewriteSql,
      guardSql: repairs[0]?.rewrittenSql,
    });

    const t0 = Date.now();
    const composio = new Composio({ apiKey });
    const rawTools = await composio.tools.getRawComposioTools({
      tools: TARGET_TOOLS,
    });
    const elapsedMs = Date.now() - t0;

    const schemaSummary = rawTools.map((tool) => {
      const params = (tool as { inputParameters?: { required?: string[]; properties?: Record<string, unknown> } })
        .inputParameters;
      return {
        slug: tool.slug,
        name: tool.name,
        toolkit: (tool as { toolkit?: { slug?: string } }).toolkit?.slug ?? "github",
        requiredParams: params?.required ?? [],
        paramCount: Object.keys(params?.properties ?? {}).length,
      };
    });

    const note = `Fetched ${schemaSummary.length} live GitHub remediation tool schemas from Composio (${schemaSummary.map((s) => s.slug).join(", ")}) in ${elapsedMs} ms and compiled a schema-ready audit comment.`;

    await ctx.runMutation(internal.workspaces.recordComposioRunInternal, {
      workspaceId: args.workspaceId,
      provider: "composio",
      toolSlugsJson: JSON.stringify(schemaSummary.map((s) => s.slug)),
      schemaSummaryJson: JSON.stringify(schemaSummary),
      draftComment,
      elapsedMs,
      status: "ready",
      note,
    });

    return {
      status: "ready",
      provider: "composio",
      tools: schemaSummary,
      draftComment,
      elapsedMs,
      note,
    };
  },
});
