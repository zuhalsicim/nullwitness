import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { analyzeRewrite, proposeGuardedRewrites } from "../shared/sql3vl";

const http = httpRouter();

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json",
};

http.route({
  path: "/api/health",
  method: "GET",
  handler: httpAction(async () => {
    return new Response(
      JSON.stringify({
        ok: true,
        service: "nullwitness",
        engine: "kleene-3vl-bounded-witness",
        partners: [
          "convex",
          "daytona",
          "photon",
          "anchorbrowser",
          "firecrawl",
          "mastra",
          "revyl",
          "sentry",
        ],
      }),
      { status: 200, headers: CORS_HEADERS },
    );
  }),
});

http.route({
  path: "/api/verify",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: CORS_HEADERS })),
});

http.route({
  path: "/api/verify",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    let body: {
      slug?: string;
      title?: string;
      ddl?: string;
      originalSql?: string;
      rewriteSql?: string;
      persist?: boolean;
    };
    try {
      body = await request.json();
    } catch {
      return new Response(JSON.stringify({ error: "Invalid JSON body" }), {
        status: 400,
        headers: CORS_HEADERS,
      });
    }

    const ddl = body.ddl ?? "";
    const originalSql = body.originalSql?.trim() ?? "";
    const rewriteSql = body.rewriteSql?.trim() ?? "";

    if (!originalSql || !rewriteSql) {
      return new Response(
        JSON.stringify({ error: "Both originalSql and rewriteSql are required" }),
        { status: 400, headers: CORS_HEADERS },
      );
    }

    const analysis = analyzeRewrite(ddl, originalSql, rewriteSql);
    const repairs =
      analysis.status === "counterexample"
        ? proposeGuardedRewrites(ddl, originalSql, rewriteSql)
        : [];

    if (body.persist && body.slug) {
      await ctx.runMutation(internal.workspaces.recordWebhookAuditInternal, {
        slug: body.slug,
        title: body.title ?? `CI check: ${body.slug}`,
        ddl,
        originalSql,
        rewriteSql,
      });
    }

    return new Response(
      JSON.stringify({
        status: analysis.status,
        checkedInstances: analysis.checkedInstances,
        elapsedMs: analysis.elapsedMs,
        witness: analysis.witness ?? null,
        sensitivities: analysis.sensitivities,
        repairs,
      }),
      { status: 200, headers: CORS_HEADERS },
    );
  }),
});

http.route({
  path: "/api/photon",
  method: "OPTIONS",
  handler: httpAction(async () => new Response(null, { status: 204, headers: CORS_HEADERS })),
});

http.route({
  path: "/api/photon",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const rawBody = await request.text();
    try {
      const result = await ctx.runAction(internal.photonTelemetry.handleWebhookInternal, {
        rawBody,
        webhookId: request.headers.get("webhook-id") ?? undefined,
        webhookTimestamp: request.headers.get("webhook-timestamp") ?? undefined,
        webhookSignature: request.headers.get("webhook-signature") ?? undefined,
      });
      return new Response(JSON.stringify(result), {
        status: 200,
        headers: CORS_HEADERS,
      });
    } catch (err) {
      return new Response(
        JSON.stringify({
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        }),
        { status: 400, headers: CORS_HEADERS },
      );
    }
  }),
});

export default http;
