"use node";

import { v } from "convex/values";
import { Daytona } from "@daytona/sdk";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { analyzeRewrite } from "../shared/sql3vl";
import {
  buildDaytonaPythonScript,
  buildFallbackDdl,
  buildSeedInserts,
  parseDaytonaSandboxOutput,
} from "../shared/daytonaScript";

export const verifyInSandbox = action({
  args: {
    workspaceId: v.id("workspaces"),
  },
  handler: async (ctx, args) => {
    const ws = await ctx.runQuery(internal.workspaces.getWorkspaceInternal, {
      workspaceId: args.workspaceId,
    });
    if (!ws) {
      throw new Error("Workspace not found");
    }

    const analysis = analyzeRewrite(ws.ddl, ws.originalSql, ws.rewriteSql);
    if (analysis.status === "parse_error") {
      throw new Error(analysis.error ?? "Cannot run sandbox verification on unparseable SQL.");
    }

    const ddlToRun = ws.ddl.trim() || buildFallbackDdl(analysis.inferredTables);
    const inserts = buildSeedInserts(analysis.witness?.tables, analysis.inferredTables);
    const seedSql = [ddlToRun, ...inserts].join("\n");

    const apiKey = process.env.DAYTONA_API_KEY?.trim();
    const region = process.env.DAYTONA_TARGET?.trim() || "eu";

    if (!apiKey) {
      const note =
        "DAYTONA_API_KEY is not configured on this Convex deployment. Set DAYTONA_API_KEY to run SQL counterexamples in a live Daytona sandbox.";
      await ctx.runMutation(internal.workspaces.recordSandboxRunInternal, {
        workspaceId: args.workspaceId,
        provider: "daytona",
        region,
        engineVersion: "unconfigured",
        status: "not_configured",
        diverged: false,
        matched3vl: false,
        originalColsJson: "[]",
        originalRowsJson: "[]",
        rewriteColsJson: "[]",
        rewriteRowsJson: "[]",
        seedSql,
        elapsedMs: 0,
        note,
      });
      return {
        status: "not_configured",
        provider: "daytona",
        note,
        diverged: false,
        matched3vl: false,
      };
    }

    const now = Date.now();
    const recent = await ctx.runQuery(internal.workspaces.countRecentSandboxRunsInternal, {
      workspaceId: args.workspaceId,
      sinceMs: now - 20_000,
      globalSinceMs: now - 60 * 60 * 1000,
    });
    if (recent.workspaceRecent > 0) {
      throw new Error(
        "Rate limit: please wait 20 seconds between Daytona sandbox runs on the same workspace.",
      );
    }
    if (recent.globalRecent >= 40) {
      throw new Error(
        "Rate limit: global Daytona sandbox hourly budget (40 runs per 60 minutes) reached. Please try again later.",
      );
    }

    const script = buildDaytonaPythonScript({
      ddl: ddlToRun,
      inserts,
      originalSql: ws.originalSql,
      rewriteSql: ws.rewriteSql,
    });

    const t0 = Date.now();
    const daytona = new Daytona({ apiKey });
    let sandboxId: string | undefined;
    let sandbox: Awaited<ReturnType<typeof daytona.v0.create>> | undefined;

    try {
      sandbox = await daytona.v0.create(
        {
          language: "python",
          target: region,
          ephemeral: true,
          autoStopInterval: 5,
          networkBlockAll: true,
          labels: { app: "nullwitness", purpose: "sql-3vl-verify" },
        },
        { timeout: 60 },
      );
      sandboxId = sandbox.id;

      const execRes = await sandbox.process.codeRun(script, undefined, 30);
      const elapsedMs = Date.now() - t0;
      const rawOutput = execRes.artifacts?.stdout || execRes.result || "";
      const parsed = parseDaytonaSandboxOutput(rawOutput);

      const expectedDivergence = analysis.status === "counterexample";
      const matched3vl = parsed.ok && parsed.diverged === expectedDivergence;
      const engineVersion = `SQLite ${parsed.sqliteVersion} (Python ${parsed.pythonVersion})`;
      const status = !parsed.ok ? "sql_error" : parsed.diverged ? "diverged" : "matched";
      const note = !parsed.ok
        ? parsed.error ?? "SQL execution error inside Daytona sandbox."
        : parsed.diverged
          ? `Daytona ${engineVersion} confirmed row divergence: original returned ${parsed.originalRows.length} row(s), rewrite returned ${parsed.rewriteRows.length} row(s).`
          : `Daytona ${engineVersion} returned identical rows (${parsed.originalRows.length} row(s)) on the witness instance.`;

      await ctx.runMutation(internal.workspaces.recordSandboxRunInternal, {
        workspaceId: args.workspaceId,
        provider: "daytona",
        sandboxId,
        region,
        engineVersion,
        status,
        diverged: parsed.diverged,
        matched3vl,
        originalColsJson: JSON.stringify(parsed.originalCols),
        originalRowsJson: JSON.stringify(parsed.originalRows),
        rewriteColsJson: JSON.stringify(parsed.rewriteCols),
        rewriteRowsJson: JSON.stringify(parsed.rewriteRows),
        seedSql,
        elapsedMs,
        note,
      });

      if (process.env.PHOTON_API_KEY && process.env.PHOTON_PROJECT_ID) {
        await ctx.scheduler.runAfter(0, internal.photonTelemetry.emitRunTraceInternal, {
          workspaceId: args.workspaceId,
          trigger: "daytona",
          daytonaDiverged: parsed.diverged,
        });
      }

      return {
        status,
        provider: "daytona",
        sandboxId,
        region,
        engineVersion,
        diverged: parsed.diverged,
        matched3vl,
        originalCols: parsed.originalCols,
        originalRows: parsed.originalRows,
        rewriteCols: parsed.rewriteCols,
        rewriteRows: parsed.rewriteRows,
        elapsedMs,
        note,
      };
    } catch (err) {
      const elapsedMs = Date.now() - t0;
      const msg = err instanceof Error ? err.message : String(err);
      await ctx.runMutation(internal.workspaces.recordSandboxRunInternal, {
        workspaceId: args.workspaceId,
        provider: "daytona",
        sandboxId,
        region,
        engineVersion: "daytona-sandbox",
        status: "sandbox_error",
        diverged: false,
        matched3vl: false,
        originalColsJson: "[]",
        originalRowsJson: "[]",
        rewriteColsJson: "[]",
        rewriteRowsJson: "[]",
        seedSql,
        elapsedMs,
        note: msg,
      });
      throw new Error(`Daytona sandbox verification failed: ${msg}`);
    } finally {
      if (sandbox) {
        await sandbox.delete().catch(() => {});
      }
      await daytona.close().catch(() => {});
    }
  },
});
