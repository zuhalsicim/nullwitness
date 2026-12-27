"use node";

import crypto from "node:crypto";
import { v } from "convex/values";
import { WorkOS } from "@workos-inc/node";
import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";

const DEFAULT_CALLBACK_URL = "https://dapper-avocet-906.convex.site/api/workos/callback";

export const getAuthStatus = action({
  args: {},
  handler: async () => {
    const apiKey = process.env.WORKOS_API_KEY?.trim();
    const clientId = process.env.WORKOS_CLIENT_ID?.trim();
    if (!apiKey || !clientId) {
      return {
        configured: false,
        loginUrl: null,
        orgCount: 0,
        note: "WORKOS_API_KEY / WORKOS_CLIENT_ID not configured.",
      };
    }

    const workos = new WorkOS(apiKey);
    const orgs = await workos.organizations.listOrganizations({ limit: 5 });
    const loginUrl = workos.userManagement.getAuthorizationUrl({
      provider: "authkit",
      clientId,
      redirectUri: process.env.WORKOS_REDIRECT_URI?.trim() || DEFAULT_CALLBACK_URL,
    });

    return {
      configured: true,
      loginUrl,
      orgCount: orgs.data.length,
      orgNames: orgs.data.map((o) => o.name),
      note: `WorkOS AuthKit live (${orgs.data.length} organization(s) reachable).`,
    };
  },
});

export const completeCallbackInternal = internalAction({
  args: {
    code: v.string(),
  },
  handler: async (ctx, args) => {
    const apiKey = process.env.WORKOS_API_KEY?.trim();
    const clientId = process.env.WORKOS_CLIENT_ID?.trim();
    if (!apiKey || !clientId) {
      throw new Error("WorkOS is not configured on this deployment.");
    }

    const workos = new WorkOS(apiKey);
    const authRes = await workos.userManagement.authenticateWithCode({
      clientId,
      code: args.code,
    });

    const token = crypto.randomBytes(24).toString("hex");
    await ctx.runMutation(internal.workspaces.recordWorkosSessionInternal, {
      token,
      userId: authRes.user.id,
      email: authRes.user.email,
      firstName: authRes.user.firstName ?? undefined,
      lastName: authRes.user.lastName ?? undefined,
      organizationName: authRes.organizationId ?? undefined,
    });

    return { token, email: authRes.user.email };
  },
});
