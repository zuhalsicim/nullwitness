import { v } from "convex/values";
import { internalMutation, internalQuery, mutation, query } from "./_generated/server";
import { internal } from "./_generated/api";
import { analyzeRewrite } from "../shared/sql3vl";
import { SQL_PRESETS } from "../shared/presets";

export const listWorkspaces = query({
  args: {
    searchText: v.optional(v.string()),
    statusFilter: v.optional(
      v.union(
        v.literal("counterexample"),
        v.literal("equivalent_bounded"),
        v.literal("parse_error"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const q = args.searchText?.trim();
    if (q) {
      return await ctx.db
        .query("workspaces")
        .withSearchIndex("search_workspaces", (s) => {
          const base = s.search("title", q);
          return args.statusFilter ? base.eq("status", args.statusFilter) : base;
        })
        .take(25);
    }
    const all = await ctx.db.query("workspaces").withIndex("by_updated").order("desc").take(40);
    if (args.statusFilter) {
      return all.filter((w) => w.status === args.statusFilter);
    }
    return all;
  },
});

export const getWorkspaceBySlug = query({
  args: { slug: v.string() },
  handler: async (ctx, args) => {
    const ws = await ctx.db
      .query("workspaces")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .first();
    if (!ws) return null;

    const analyses = await ctx.db
      .query("analyses")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", ws._id))
      .order("desc")
      .take(12);

    const repairs = await ctx.db
      .query("repairs")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", ws._id))
      .order("desc")
      .take(8);

    const watchRuns = await ctx.db
      .query("watchRuns")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", ws._id))
      .order("desc")
      .take(5);

    const sandboxRuns = await ctx.db
      .query("sandboxRuns")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", ws._id))
      .order("desc")
      .take(5);

    const photonRuns = await ctx.db
      .query("photonRuns")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", ws._id))
      .order("desc")
      .take(5);

    return { workspace: ws, analyses, repairs, watchRuns, sandboxRuns, photonRuns };
  },
});

export const getWorkspaceInternal = internalQuery({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    return await ctx.db.get(args.workspaceId);
  },
});

export const listWatchedWorkspacesInternal = internalQuery({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("workspaces").withIndex("by_updated").order("desc").take(50);
    return all.filter((w) => Boolean(w.watchedUrl));
  },
});

export const seedPresets = mutation({
  args: {},
  handler: async (ctx) => {
    let created = 0;
    const now = Date.now();
    for (let i = 0; i < SQL_PRESETS.length; i++) {
      const preset = SQL_PRESETS[i];
      const existing = await ctx.db
        .query("workspaces")
        .withIndex("by_slug", (q) => q.eq("slug", preset.slug))
        .first();
      if (existing) continue;

      const result = analyzeRewrite(preset.ddl, preset.originalSql, preset.rewriteSql);
      const workspaceId = await ctx.db.insert("workspaces", {
        slug: preset.slug,
        title: preset.title,
        category: preset.category,
        dialect: "PostgreSQL",
        ddl: preset.ddl,
        originalSql: preset.originalSql,
        rewriteSql: preset.rewriteSql,
        status: result.status,
        violatedRule: result.witness?.violatedRule,
        diffSummary: result.witness?.diffSummary ?? result.error,
        checkedInstances: result.checkedInstances,
        elapsedMs: result.elapsedMs,
        witnessJson: result.witness ? JSON.stringify(result.witness) : undefined,
        sensitivitiesJson:
          result.sensitivities.length > 0 ? JSON.stringify(result.sensitivities) : undefined,
        updatedAt: now - i * 1000,
      });

      await ctx.db.insert("analyses", {
        workspaceId,
        originalSql: preset.originalSql,
        rewriteSql: preset.rewriteSql,
        status: result.status,
        violatedRule: result.witness?.violatedRule,
        checkedInstances: result.checkedInstances,
        elapsedMs: result.elapsedMs,
        source: "manual",
        createdAt: now - i * 1000,
      });
      created++;
    }
    return { created };
  },
});

export const saveAndVerify = mutation({
  args: {
    slug: v.string(),
    title: v.string(),
    category: v.optional(v.string()),
    dialect: v.optional(v.string()),
    ddl: v.string(),
    originalSql: v.string(),
    rewriteSql: v.string(),
    watchedUrl: v.optional(v.string()),
    source: v.optional(
      v.union(
        v.literal("manual"),
        v.literal("firecrawl"),
        v.literal("anchorbrowser"),
        v.literal("mastra"),
        v.literal("photon"),
        v.literal("http_webhook"),
        v.literal("cron"),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const result = analyzeRewrite(args.ddl, args.originalSql, args.rewriteSql);
    const now = Date.now();

    const existing = await ctx.db
      .query("workspaces")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .first();

    const patch = {
      title: args.title,
      category: args.category ?? existing?.category ?? "Custom",
      dialect: args.dialect ?? existing?.dialect ?? "PostgreSQL",
      ddl: args.ddl,
      originalSql: args.originalSql,
      rewriteSql: args.rewriteSql,
      status: result.status,
      violatedRule: result.witness?.violatedRule,
      diffSummary: result.witness?.diffSummary ?? result.error,
      checkedInstances: result.checkedInstances,
      elapsedMs: result.elapsedMs,
      witnessJson: result.witness ? JSON.stringify(result.witness) : undefined,
      sensitivitiesJson:
        result.sensitivities.length > 0 ? JSON.stringify(result.sensitivities) : undefined,
      watchedUrl: args.watchedUrl !== undefined ? args.watchedUrl : existing?.watchedUrl,
      updatedAt: now,
    };

    const workspaceId = existing
      ? (await ctx.db.patch(existing._id, patch), existing._id)
      : await ctx.db.insert("workspaces", { slug: args.slug, ...patch });

    await ctx.db.insert("analyses", {
      workspaceId,
      originalSql: args.originalSql,
      rewriteSql: args.rewriteSql,
      status: result.status,
      violatedRule: result.witness?.violatedRule,
      checkedInstances: result.checkedInstances,
      elapsedMs: result.elapsedMs,
      source: args.source ?? "manual",
      createdAt: now,
    });

    if (result.status === "counterexample" && (args.source ?? "manual") === "manual") {
      await ctx.scheduler.runAfter(0, internal.mastraRepair.synthesizeGuardInternal, {
        workspaceId,
      });
    }

    return { workspaceId, result };
  },
});

export const recordRepairsInternal = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    engine: v.string(),
    candidates: v.array(
      v.object({
        title: v.string(),
        strategy: v.string(),
        rewrittenSql: v.string(),
        guardAdded: v.string(),
        explanation: v.string(),
        verifiedEquivalent: v.boolean(),
        checkedInstances: v.number(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("repairs")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", args.workspaceId))
      .collect();
    for (const old of existing) {
      await ctx.db.delete(old._id);
    }
    const now = Date.now();
    for (const c of args.candidates) {
      await ctx.db.insert("repairs", {
        workspaceId: args.workspaceId,
        ...c,
        engine: args.engine,
        createdAt: now,
      });
    }
  },
});

export const recordWatchRunInternal = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    url: v.string(),
    extractedStatements: v.number(),
    brokenRewrites: v.number(),
    provider: v.string(),
    status: v.string(),
    note: v.optional(v.string()),
    ddl: v.optional(v.string()),
    originalSql: v.optional(v.string()),
    rewriteSql: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    await ctx.db.insert("watchRuns", {
      workspaceId: args.workspaceId,
      url: args.url,
      extractedStatements: args.extractedStatements,
      brokenRewrites: args.brokenRewrites,
      provider: args.provider,
      status: args.status,
      note: args.note,
      checkedAt: now,
    });

    if (args.ddl && args.originalSql && args.rewriteSql) {
      const result = analyzeRewrite(args.ddl, args.originalSql, args.rewriteSql);
      await ctx.db.patch(args.workspaceId, {
        ddl: args.ddl,
        originalSql: args.originalSql,
        rewriteSql: args.rewriteSql,
        watchedUrl: args.url,
        status: result.status,
        violatedRule: result.witness?.violatedRule,
        diffSummary: result.witness?.diffSummary ?? result.error,
        checkedInstances: result.checkedInstances,
        elapsedMs: result.elapsedMs,
        witnessJson: result.witness ? JSON.stringify(result.witness) : undefined,
        sensitivitiesJson:
          result.sensitivities.length > 0 ? JSON.stringify(result.sensitivities) : undefined,
        updatedAt: now,
      });
      await ctx.db.insert("analyses", {
        workspaceId: args.workspaceId,
        originalSql: args.originalSql,
        rewriteSql: args.rewriteSql,
        status: result.status,
        violatedRule: result.witness?.violatedRule,
        checkedInstances: result.checkedInstances,
        elapsedMs: result.elapsedMs,
        source: args.provider === "anchorbrowser" ? "anchorbrowser" : "firecrawl",
        createdAt: now,
      });
    }
  },
});

export const recordWebhookAuditInternal = internalMutation({
  args: {
    slug: v.string(),
    title: v.string(),
    ddl: v.string(),
    originalSql: v.string(),
    rewriteSql: v.string(),
  },
  handler: async (ctx, args) => {
    const result = analyzeRewrite(args.ddl, args.originalSql, args.rewriteSql);
    const now = Date.now();
    const existing = await ctx.db
      .query("workspaces")
      .withIndex("by_slug", (q) => q.eq("slug", args.slug))
      .first();

    const workspaceId = existing
      ? (await ctx.db.patch(existing._id, {
          title: args.title,
          ddl: args.ddl,
          originalSql: args.originalSql,
          rewriteSql: args.rewriteSql,
          status: result.status,
          violatedRule: result.witness?.violatedRule,
          diffSummary: result.witness?.diffSummary ?? result.error,
          checkedInstances: result.checkedInstances,
          elapsedMs: result.elapsedMs,
          witnessJson: result.witness ? JSON.stringify(result.witness) : undefined,
          sensitivitiesJson:
            result.sensitivities.length > 0 ? JSON.stringify(result.sensitivities) : undefined,
          updatedAt: now,
        }),
        existing._id)
      : await ctx.db.insert("workspaces", {
          slug: args.slug,
          title: args.title,
          category: "CI Webhook",
          dialect: "PostgreSQL",
          ddl: args.ddl,
          originalSql: args.originalSql,
          rewriteSql: args.rewriteSql,
          status: result.status,
          violatedRule: result.witness?.violatedRule,
          diffSummary: result.witness?.diffSummary ?? result.error,
          checkedInstances: result.checkedInstances,
          elapsedMs: result.elapsedMs,
          witnessJson: result.witness ? JSON.stringify(result.witness) : undefined,
          sensitivitiesJson:
            result.sensitivities.length > 0 ? JSON.stringify(result.sensitivities) : undefined,
          updatedAt: now,
        });

    await ctx.db.insert("analyses", {
      workspaceId,
      originalSql: args.originalSql,
      rewriteSql: args.rewriteSql,
      status: result.status,
      violatedRule: result.witness?.violatedRule,
      checkedInstances: result.checkedInstances,
      elapsedMs: result.elapsedMs,
      source: "http_webhook",
      createdAt: now,
    });

    return { workspaceId, result };
  },
});

export const countRecentSandboxRunsInternal = internalQuery({
  args: {
    workspaceId: v.id("workspaces"),
    sinceMs: v.number(),
    globalSinceMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const wsRuns = await ctx.db
      .query("sandboxRuns")
      .withIndex("by_workspace", (q) =>
        q.eq("workspaceId", args.workspaceId).gte("createdAt", args.sinceMs),
      )
      .take(50);

    const gSince = args.globalSinceMs ?? args.sinceMs;
    const globalRuns = await ctx.db
      .query("sandboxRuns")
      .withIndex("by_created", (q) => q.gte("createdAt", gSince))
      .take(200);

    return {
      workspaceRecent: wsRuns.length,
      globalRecent: globalRuns.length,
    };
  },
});

export const recordSandboxRunInternal = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    provider: v.string(),
    sandboxId: v.optional(v.string()),
    region: v.optional(v.string()),
    engineVersion: v.string(),
    status: v.string(),
    diverged: v.boolean(),
    matched3vl: v.boolean(),
    originalColsJson: v.string(),
    originalRowsJson: v.string(),
    rewriteColsJson: v.string(),
    rewriteRowsJson: v.string(),
    seedSql: v.string(),
    elapsedMs: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("sandboxRuns", {
      ...args,
      createdAt: Date.now(),
    });
    return { sandboxRunId: id };
  },
});

export const countRecentWatchRunsInternal = internalQuery({
  args: {
    workspaceId: v.id("workspaces"),
    sinceMs: v.number(),
    globalSinceMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const wsRuns = await ctx.db
      .query("watchRuns")
      .withIndex("by_workspace", (q) =>
        q.eq("workspaceId", args.workspaceId).gte("checkedAt", args.sinceMs),
      )
      .take(50);

    const gSince = args.globalSinceMs ?? args.sinceMs;
    const globalRuns = await ctx.db
      .query("watchRuns")
      .withIndex("by_checked", (q) => q.gte("checkedAt", gSince))
      .take(200);

    return {
      workspaceRecent: wsRuns.length,
      globalRecent: globalRuns.length,
    };
  },
});

export const countRecentPhotonRunsInternal = internalQuery({
  args: {
    workspaceId: v.id("workspaces"),
    sinceMs: v.number(),
    globalSinceMs: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const wsRuns = await ctx.db
      .query("photonRuns")
      .withIndex("by_workspace", (q) =>
        q.eq("workspaceId", args.workspaceId).gte("createdAt", args.sinceMs),
      )
      .take(50);

    const gSince = args.globalSinceMs ?? args.sinceMs;
    const globalRuns = await ctx.db
      .query("photonRuns")
      .withIndex("by_created", (q) => q.gte("createdAt", gSince))
      .take(200);

    return {
      workspaceRecent: wsRuns.length,
      globalRecent: globalRuns.length,
    };
  },
});

export const recordPhotonRunInternal = internalMutation({
  args: {
    workspaceId: v.id("workspaces"),
    projectId: v.string(),
    projectName: v.string(),
    traceId: v.string(),
    trigger: v.string(),
    status: v.string(),
    httpStatus: v.number(),
    spacesCount: v.number(),
    elapsedMs: v.number(),
    note: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("photonRuns", {
      ...args,
      createdAt: Date.now(),
    });
    return { photonRunId: id };
  },
});
