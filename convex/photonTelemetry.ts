"use node";

import { randomBytes } from "node:crypto";
import { v } from "convex/values";
import { Photon, parseWebhook } from "@photon-ai/api/2026-07-01";
import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { analyzeRewrite, proposeGuardedRewrites } from "../shared/sql3vl";
import {
  buildPhotonOtlpPayload,
  formatPhotonWitnessReply,
  parsePhotonSqlMessage,
} from "../shared/photonOtlp";

function hexId(bytes: number): string {
  return randomBytes(bytes).toString("hex");
}

async function runPhotonTelemetry(
  ctx: {
    runQuery: typeof action extends never ? never : any;
    runMutation: typeof action extends never ? never : any;
  },
  args: {
    workspaceId: Id<"workspaces">;
    trigger: "manual" | "mastra" | "daytona" | "webhook";
    daytonaDiverged?: boolean;
    repairsCount?: number;
    enforceRateLimit: boolean;
  },
) {
  const ws = await ctx.runQuery(internal.workspaces.getWorkspaceInternal, {
    workspaceId: args.workspaceId,
  });
  if (!ws) {
    throw new Error("Workspace not found");
  }

  const apiKey = process.env.PHOTON_API_KEY?.trim();
  const projectId = process.env.PHOTON_PROJECT_ID?.trim();
  const traceId = hexId(16);

  if (!apiKey || !projectId) {
    const note =
      "PHOTON_API_KEY and PHOTON_PROJECT_ID are not configured on this Convex deployment. Set them to stream OTLP traces into Photon Insights.";
    await ctx.runMutation(internal.workspaces.recordPhotonRunInternal, {
      workspaceId: args.workspaceId,
      projectId: projectId ?? "unconfigured",
      projectName: "unconfigured",
      traceId,
      trigger: args.trigger,
      status: "not_configured",
      httpStatus: 0,
      spacesCount: 0,
      elapsedMs: 0,
      note,
    });
    return { status: "not_configured", traceId, note, httpStatus: 0, spacesCount: 0 };
  }

  if (args.enforceRateLimit) {
    const now = Date.now();
    const recent = await ctx.runQuery(internal.workspaces.countRecentPhotonRunsInternal, {
      workspaceId: args.workspaceId,
      sinceMs: now - 15_000,
      globalSinceMs: now - 60 * 60 * 1000,
    });
    if (recent.workspaceRecent > 0) {
      throw new Error("Rate limit: please wait 15 seconds between manual Photon trace syncs.");
    }
    if (recent.globalRecent >= 80) {
      throw new Error("Rate limit: hourly Photon telemetry budget (80 runs/hr) reached.");
    }
  }

  const t0 = Date.now();
  const photon = new Photon({
    headers: { Authorization: `Bearer ${apiKey}` },
  });

  try {
    const [projectInfo, spacesInfo] = await Promise.all([
      photon.projects.get({ path: { projectId } }),
      photon.projects
        .listSpaces({ path: { projectId } })
        .catch(() => ({ items: [] as unknown[] })),
    ]);

    const projectName = projectInfo.name || "NullWitness";
    const spacesCount = Array.isArray(spacesInfo.items) ? spacesInfo.items.length : 0;

    const payload = buildPhotonOtlpPayload({
      traceId,
      rootSpanId: hexId(8),
      toolSpanId: hexId(8),
      startMs: t0,
      endMs: Date.now() + 5,
      workspaceSlug: ws.slug,
      workspaceTitle: ws.title,
      trigger: args.trigger,
      verdict: ws.status,
      violatedRule: ws.violatedRule,
      checkedInstances: ws.checkedInstances,
      daytonaDiverged: args.daytonaDiverged,
      repairsCount: args.repairsCount,
    });

    const otlpUrl = `https://api.photon.codes/v1/projects/${encodeURIComponent(projectId)}/insights/otel/v1/traces`;
    const otlpResp = await fetch(otlpUrl, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    const elapsedMs = Date.now() - t0;
    const ok = otlpResp.ok;
    const status = ok ? "ingested" : "http_error";
    const note = ok
      ? `Streamed GenAI OTLP trace ${traceId.slice(0, 12)} to Photon Insights (${projectName}, HTTP ${otlpResp.status}, ${spacesCount} messaging space(s)).`
      : `Photon Insights returned HTTP ${otlpResp.status}: ${(await otlpResp.text()).slice(0, 160)}`;

    await ctx.runMutation(internal.workspaces.recordPhotonRunInternal, {
      workspaceId: args.workspaceId,
      projectId,
      projectName,
      traceId,
      trigger: args.trigger,
      status,
      httpStatus: otlpResp.status,
      spacesCount,
      elapsedMs,
      note,
    });

    return {
      status,
      projectId,
      projectName,
      traceId,
      httpStatus: otlpResp.status,
      spacesCount,
      elapsedMs,
      note,
    };
  } catch (err) {
    const elapsedMs = Date.now() - t0;
    const msg = err instanceof Error ? err.message : String(err);
    await ctx.runMutation(internal.workspaces.recordPhotonRunInternal, {
      workspaceId: args.workspaceId,
      projectId,
      projectName: "NullWitness",
      traceId,
      trigger: args.trigger,
      status: "error",
      httpStatus: 0,
      spacesCount: 0,
      elapsedMs,
      note: msg,
    });
    if (args.enforceRateLimit) {
      throw new Error(`Photon sync failed: ${msg}`);
    }
    return { status: "error", traceId, httpStatus: 0, spacesCount: 0, note: msg };
  }
}

export const emitRunTrace = action({
  args: {
    workspaceId: v.id("workspaces"),
    trigger: v.optional(
      v.union(
        v.literal("manual"),
        v.literal("mastra"),
        v.literal("daytona"),
        v.literal("webhook"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    return await runPhotonTelemetry(ctx, {
      workspaceId: args.workspaceId,
      trigger: args.trigger ?? "manual",
      enforceRateLimit: true,
    });
  },
});

export const emitRunTraceInternal = internalAction({
  args: {
    workspaceId: v.id("workspaces"),
    trigger: v.union(
      v.literal("manual"),
      v.literal("mastra"),
      v.literal("daytona"),
      v.literal("webhook"),
    ),
    daytonaDiverged: v.optional(v.boolean()),
    repairsCount: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    return await runPhotonTelemetry(ctx, {
      workspaceId: args.workspaceId,
      trigger: args.trigger,
      daytonaDiverged: args.daytonaDiverged,
      repairsCount: args.repairsCount,
      enforceRateLimit: false,
    });
  },
});

export const handleWebhookInternal = internalAction({
  args: {
    rawBody: v.string(),
    webhookId: v.optional(v.string()),
    webhookTimestamp: v.optional(v.string()),
    webhookSignature: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const signingSecret = process.env.PHOTON_WEBHOOK_SECRET?.trim();
    let eventType = "custom.sql_check";
    let messageText = "";

    if (signingSecret && args.webhookSignature) {
      const event = parseWebhook(
        args.rawBody,
        {
          "webhook-id": args.webhookId ?? "",
          "webhook-timestamp": args.webhookTimestamp ?? "",
          "webhook-signature": args.webhookSignature,
        },
        { secret: signingSecret },
      );
      eventType = event.type;
      const dataObj =
        !event.unknown && "data" in event
          ? ((event as { data?: Record<string, unknown> }).data ?? undefined)
          : undefined;
      const content = dataObj?.content as Record<string, unknown> | undefined;
      if (typeof content?.text === "string") {
        messageText = content.text;
      } else if (typeof dataObj?.text === "string") {
        messageText = dataObj.text;
      }
    } else {
      const parsed = JSON.parse(args.rawBody) as {
        type?: string;
        text?: string;
        data?: { content?: { text?: string }; text?: string };
      };
      eventType = parsed.type ?? "custom.sql_check";
      messageText =
        parsed.text ??
        parsed.data?.content?.text ??
        parsed.data?.text ??
        "";
    }

    const sqlPair = parsePhotonSqlMessage(messageText);
    if (!sqlPair) {
      return {
        ok: true,
        eventType,
        verified: false,
        reply: "Send two SELECT queries (and optional CREATE TABLE DDL) to verify SQL three-valued logic equivalence.",
      };
    }

    const analysis = analyzeRewrite(sqlPair.ddl, sqlPair.originalSql, sqlPair.rewriteSql);
    const repairs =
      analysis.status === "counterexample"
        ? proposeGuardedRewrites(sqlPair.ddl, sqlPair.originalSql, sqlPair.rewriteSql)
        : [];
    const reply = formatPhotonWitnessReply({
      status: analysis.status,
      checkedInstances: analysis.checkedInstances,
      violatedRule: analysis.witness?.violatedRule,
      diffSummary: analysis.witness?.diffSummary ?? analysis.error,
      topRepairSql: repairs[0]?.rewrittenSql,
    });

    const slug = `photon-${Date.now().toString(36)}`;
    const saved = await ctx.runMutation(internal.workspaces.recordWebhookAuditInternal, {
      slug,
      title: `Photon check (${eventType})`,
      ddl: sqlPair.ddl,
      originalSql: sqlPair.originalSql,
      rewriteSql: sqlPair.rewriteSql,
    });

    await runPhotonTelemetry(ctx, {
      workspaceId: saved.workspaceId,
      trigger: "webhook",
      repairsCount: repairs.length,
      enforceRateLimit: false,
    });

    return {
      ok: true,
      eventType,
      verified: true,
      slug,
      status: analysis.status,
      checkedInstances: analysis.checkedInstances,
      reply,
    };
  },
});
