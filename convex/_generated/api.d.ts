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
import type * as crons from "../crons.js";
import type * as daytonaVerify from "../daytonaVerify.js";
import type * as firecrawlImport from "../firecrawlImport.js";
import type * as http from "../http.js";
import type * as mastraRepair from "../mastraRepair.js";
import type * as photonTelemetry from "../photonTelemetry.js";
import type * as workspaces from "../workspaces.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  anchorImport: typeof anchorImport;
  crons: typeof crons;
  daytonaVerify: typeof daytonaVerify;
  firecrawlImport: typeof firecrawlImport;
  http: typeof http;
  mastraRepair: typeof mastraRepair;
  photonTelemetry: typeof photonTelemetry;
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

export declare const components: {};
