import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  workspaces: defineTable({
    slug: v.string(),
    title: v.string(),
    category: v.string(),
    dialect: v.string(),
    ddl: v.string(),
    originalSql: v.string(),
    rewriteSql: v.string(),
    status: v.union(
      v.literal("counterexample"),
      v.literal("equivalent_bounded"),
      v.literal("parse_error"),
    ),
    violatedRule: v.optional(v.string()),
    diffSummary: v.optional(v.string()),
    checkedInstances: v.number(),
    elapsedMs: v.number(),
    witnessJson: v.optional(v.string()),
    sensitivitiesJson: v.optional(v.string()),
    watchedUrl: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_slug", ["slug"])
    .index("by_updated", ["updatedAt"])
    .searchIndex("search_workspaces", {
      searchField: "title",
      filterFields: ["status", "category"],
    }),

  analyses: defineTable({
    workspaceId: v.id("workspaces"),
    originalSql: v.string(),
    rewriteSql: v.string(),
    status: v.string(),
    violatedRule: v.optional(v.string()),
    checkedInstances: v.number(),
    elapsedMs: v.number(),
    source: v.union(
      v.literal("manual"),
      v.literal("firecrawl"),
      v.literal("anchorbrowser"),
      v.literal("mastra"),
      v.literal("photon"),
      v.literal("http_webhook"),
      v.literal("cron"),
    ),
    createdAt: v.number(),
  }).index("by_workspace", ["workspaceId", "createdAt"]),

  repairs: defineTable({
    workspaceId: v.id("workspaces"),
    title: v.string(),
    strategy: v.string(),
    rewrittenSql: v.string(),
    guardAdded: v.string(),
    explanation: v.string(),
    verifiedEquivalent: v.boolean(),
    checkedInstances: v.number(),
    engine: v.string(),
    createdAt: v.number(),
  }).index("by_workspace", ["workspaceId", "createdAt"]),

  watchRuns: defineTable({
    workspaceId: v.id("workspaces"),
    url: v.string(),
    extractedStatements: v.number(),
    brokenRewrites: v.number(),
    provider: v.string(),
    status: v.string(),
    note: v.optional(v.string()),
    checkedAt: v.number(),
  })
    .index("by_workspace", ["workspaceId", "checkedAt"])
    .index("by_checked", ["checkedAt"]),

  photonRuns: defineTable({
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
    createdAt: v.number(),
  })
    .index("by_workspace", ["workspaceId", "createdAt"])
    .index("by_created", ["createdAt"]),

  sandboxRuns: defineTable({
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
    createdAt: v.number(),
  })
    .index("by_workspace", ["workspaceId", "createdAt"])
    .index("by_created", ["createdAt"]),
});
