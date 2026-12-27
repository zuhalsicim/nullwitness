"use node";

import { v } from "convex/values";
import { AssemblyAI } from "assemblyai";
import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { analyzeRewrite, proposeGuardedRewrites } from "../shared/sql3vl";
import { buildCounterexampleNarration, pcm16ToWav } from "../shared/partnerHelpers";

export const generateAudioBrief = action({
  args: {
    workspaceId: v.id("workspaces"),
  },
  handler: async (ctx, args) => {
    const apiKey = process.env.ASSEMBLYAI_API_KEY?.trim();
    if (!apiKey) {
      return {
        status: "not_configured",
        note: "ASSEMBLYAI_API_KEY is not configured on this Convex deployment.",
      };
    }

    const limit = await ctx.runMutation(internal.workspaces.consumeRateLimitInternal, {
      name: "assemblyaiTts",
    });
    if (!limit.ok) {
      return {
        status: "rate_limited",
        note: "AssemblyAI TTS cooldown active via @convex-dev/rate-limiter; replay the latest audio brief below.",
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

    const script = buildCounterexampleNarration({
      title: ws.title,
      status: analysis.status,
      violatedRule: analysis.witness?.violatedRule,
      diffSummary: analysis.witness?.diffSummary,
      guardSql: repairs[0]?.rewrittenSql,
    });

    const t0 = Date.now();
    const client = new AssemblyAI({ apiKey });
    const tts = await client.tts.synthesize({ text: script });
    const pcmBytes =
      tts.audio instanceof Uint8Array ? tts.audio : new Uint8Array(tts.audio as ArrayBuffer);
    const wavBytes = pcm16ToWav(pcmBytes, tts.sampleRate || 24000, 1);

    const blob = new Blob([wavBytes.buffer as ArrayBuffer], { type: "audio/wav" });
    const storageId = await ctx.storage.store(blob);
    const audioUrl = await ctx.storage.getUrl(storageId);
    const elapsedMs = Date.now() - t0;

    const durationMs = typeof tts.audioDurationMs === "number" ? tts.audioDurationMs : 0;
    const billedCharacters =
      typeof tts.billedCharacters === "number" ? tts.billedCharacters : script.length;
    const model = tts.model || "assemblyai-tts-1-1";
    const voiceId = tts.voiceId || "default";
    const note = `Synthesized ${(durationMs / 1000).toFixed(1)}s spoken 3VL diagnostic brief via AssemblyAI (${model}, ${billedCharacters} chars) and stored WAV in Convex File Storage in ${elapsedMs} ms.`;

    await ctx.runMutation(internal.workspaces.recordAudioBriefInternal, {
      workspaceId: args.workspaceId,
      provider: "assemblyai",
      model,
      voiceId,
      storageId,
      durationMs,
      billedCharacters,
      script,
      status: "ready",
      note,
    });

    return {
      status: "ready",
      provider: "assemblyai",
      model,
      voiceId,
      durationMs,
      billedCharacters,
      audioUrl,
      script,
      elapsedMs,
      note,
    };
  },
});
