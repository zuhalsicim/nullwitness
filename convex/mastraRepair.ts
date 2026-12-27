"use node";

import { v } from "convex/values";
import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { createStep, createWorkflow } from "@mastra/core/workflows";
import { z } from "zod";
import { analyzeRewrite, proposeGuardedRewrites } from "../shared/sql3vl";

const repairInputSchema = z.object({
  ddl: z.string(),
  originalSql: z.string(),
  rewriteSql: z.string(),
});

const repairCandidateSchema = z.object({
  title: z.string(),
  strategy: z.string(),
  rewrittenSql: z.string(),
  guardAdded: z.string(),
  explanation: z.string(),
  verifiedEquivalent: z.boolean(),
  checkedInstances: z.number(),
});

const diagnoseStep = createStep({
  id: "diagnose-3vl-counterexample",
  inputSchema: repairInputSchema,
  outputSchema: z.object({
    ddl: z.string(),
    originalSql: z.string(),
    rewriteSql: z.string(),
    status: z.string(),
    violatedRule: z.string(),
    checkedInstances: z.number(),
  }),
  execute: async ({ inputData }) => {
    const analysis = analyzeRewrite(
      inputData.ddl,
      inputData.originalSql,
      inputData.rewriteSql,
    );
    return {
      ddl: inputData.ddl,
      originalSql: inputData.originalSql,
      rewriteSql: inputData.rewriteSql,
      status: analysis.status,
      violatedRule: analysis.witness?.violatedRule ?? "none",
      checkedInstances: analysis.checkedInstances,
    };
  },
});

const synthesizeAndVerifyStep = createStep({
  id: "synthesize-and-verify-guards",
  inputSchema: z.object({
    ddl: z.string(),
    originalSql: z.string(),
    rewriteSql: z.string(),
    status: z.string(),
    violatedRule: z.string(),
    checkedInstances: z.number(),
  }),
  outputSchema: z.object({
    candidates: z.array(repairCandidateSchema),
    violatedRule: z.string(),
  }),
  execute: async ({ inputData }) => {
    const candidates = proposeGuardedRewrites(
      inputData.ddl,
      inputData.originalSql,
      inputData.rewriteSql,
    );
    return {
      candidates,
      violatedRule: inputData.violatedRule,
    };
  },
});

const sqlRepairWorkflow = createWorkflow({
  id: "nullwitness-mastra-sql-repair",
  inputSchema: repairInputSchema,
  outputSchema: z.object({
    candidates: z.array(repairCandidateSchema),
    violatedRule: z.string(),
  }),
})
  .then(diagnoseStep)
  .then(synthesizeAndVerifyStep)
  .commit();

async function runMastraRepair(ddl: string, originalSql: string, rewriteSql: string) {
  const run = await sqlRepairWorkflow.createRun();
  const res = await run.start({
    inputData: { ddl, originalSql, rewriteSql },
  });
  if (res.status === "success" && res.result) {
    return res.result;
  }
  const fallback = proposeGuardedRewrites(ddl, originalSql, rewriteSql);
  return { candidates: fallback, violatedRule: "fallback" };
}

export const synthesizeGuardInternal = internalAction({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const ws = await ctx.runQuery(internal.workspaces.getWorkspaceInternal, {
      workspaceId: args.workspaceId,
    });
    if (!ws) return { count: 0 };
    const out = await runMastraRepair(ws.ddl, ws.originalSql, ws.rewriteSql);
    await ctx.runMutation(internal.workspaces.recordRepairsInternal, {
      workspaceId: args.workspaceId,
      engine: "@mastra/core workflow + 3VL witness verifier",
      candidates: out.candidates,
    });
    return { count: out.candidates.length };
  },
});

export const runRepair = action({
  args: { workspaceId: v.id("workspaces") },
  handler: async (ctx, args) => {
    const ws = await ctx.runQuery(internal.workspaces.getWorkspaceInternal, {
      workspaceId: args.workspaceId,
    });
    if (!ws) throw new Error("Workspace not found");
    const out = await runMastraRepair(ws.ddl, ws.originalSql, ws.rewriteSql);
    await ctx.runMutation(internal.workspaces.recordRepairsInternal, {
      workspaceId: args.workspaceId,
      engine: "@mastra/core workflow + 3VL witness verifier",
      candidates: out.candidates,
    });
    if (process.env.PHOTON_API_KEY && process.env.PHOTON_PROJECT_ID) {
      await ctx.scheduler.runAfter(0, internal.photonTelemetry.emitRunTraceInternal, {
        workspaceId: args.workspaceId,
        trigger: "mastra",
        repairsCount: out.candidates.length,
      });
    }
    return out;
  },
});
