/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as anchorImport from "../anchorImport.js";
import type * as assemblyaiBrief from "../assemblyaiBrief.js";
import type * as composioAction from "../composioAction.js";
import type * as crons from "../crons.js";
import type * as daytonaVerify from "../daytonaVerify.js";
import type * as firecrawlImport from "../firecrawlImport.js";
import type * as gitcafeImport from "../gitcafeImport.js";
import type * as http from "../http.js";
import type * as mastraRepair from "../mastraRepair.js";
import type * as photonTelemetry from "../photonTelemetry.js";
import type * as rateLimits from "../rateLimits.js";
import type * as supermemoryRecall from "../supermemoryRecall.js";
import type * as tregSearch from "../tregSearch.js";
import type * as workosAuth from "../workosAuth.js";
import type * as workspaces from "../workspaces.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  anchorImport: typeof anchorImport;
  assemblyaiBrief: typeof assemblyaiBrief;
  composioAction: typeof composioAction;
  crons: typeof crons;
  daytonaVerify: typeof daytonaVerify;
  firecrawlImport: typeof firecrawlImport;
  gitcafeImport: typeof gitcafeImport;
  http: typeof http;
  mastraRepair: typeof mastraRepair;
  photonTelemetry: typeof photonTelemetry;
  rateLimits: typeof rateLimits;
  supermemoryRecall: typeof supermemoryRecall;
  tregSearch: typeof tregSearch;
  workosAuth: typeof workosAuth;
  workspaces: typeof workspaces;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
};
