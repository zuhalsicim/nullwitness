import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { api, internal } from "./_generated/api";
import { analyzeRewrite, proposeGuardedRewrites } from "../shared/sql3vl";

const http = httpRouter();

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Content-Type": "application/json",
};

const APP_BASE_URL = "https://zuhalsicimkaradavut.com/nullwitness/";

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
          "firecrawl",
          "mastra",
          "revyl",
          "sentry",
          "assemblyai",
          "supermemory",
          "composio",
          "workos",
          "gitcafe",
          "treg",
          "entire",
        ],
        optionalPartners: ["anchorbrowser"],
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

http.route({
  path: "/api/workos/login",
  method: "GET",
  handler: httpAction(async (ctx) => {
    const info = await ctx.runAction(api.workosAuth.getAuthStatus, {});
    if (!info.configured || !info.loginUrl) {
      return new Response(JSON.stringify({ ok: false, error: info.note }), {
        status: 503,
        headers: CORS_HEADERS,
      });
    }
    return Response.redirect(info.loginUrl, 302);
  }),
});

http.route({
  path: "/api/workos/callback",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const code = url.searchParams.get("code");
    if (!code) {
      return Response.redirect(`${APP_BASE_URL}?workos_error=missing_code`, 302);
    }
    try {
      const res = await ctx.runAction(internal.workosAuth.completeCallbackInternal, { code });
      return Response.redirect(`${APP_BASE_URL}?workos_session=${encodeURIComponent(res.token)}`, 302);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "auth_failed";
      return Response.redirect(
        `${APP_BASE_URL}?workos_error=${encodeURIComponent(msg.slice(0, 120))}`,
        302,
      );
    }
  }),
});

export default http;
