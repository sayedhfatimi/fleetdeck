/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as adopt from "../adopt.js";
import type * as constants from "../constants.js";
import type * as crons from "../crons.js";
import type * as fleet from "../fleet.js";
import type * as fleetEventText from "../fleetEventText.js";
import type * as http from "../http.js";
import type * as infrastructure from "../infrastructure.js";
import type * as reconciliation from "../reconciliation.js";
import type * as refreshRules from "../refreshRules.js";
import type * as servers from "../servers.js";
import type * as settings from "../settings.js";
import type * as sim_hetzner from "../sim/hetzner.js";
import type * as sshKeys from "../sshKeys.js";
import type * as usage from "../usage.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  adopt: typeof adopt;
  constants: typeof constants;
  crons: typeof crons;
  fleet: typeof fleet;
  fleetEventText: typeof fleetEventText;
  http: typeof http;
  infrastructure: typeof infrastructure;
  reconciliation: typeof reconciliation;
  refreshRules: typeof refreshRules;
  servers: typeof servers;
  settings: typeof settings;
  "sim/hetzner": typeof sim_hetzner;
  sshKeys: typeof sshKeys;
  usage: typeof usage;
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
  fleet: import("@sayedhfatimi/convex-fleet/_generated/component.js").ComponentApi<"fleet">;
};
