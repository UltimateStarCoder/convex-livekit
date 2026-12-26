/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agents from "../agents.js";
import type * as connectors from "../connectors.js";
import type * as crons from "../crons.js";
import type * as events from "../events.js";
import type * as http from "../http.js";
import type * as limits from "../limits.js";
import type * as lk from "../lk.js";
import type * as media from "../media.js";
import type * as mediaSchema from "../mediaSchema.js";
import type * as pages from "../pages.js";
import type * as participants from "../participants.js";
import type * as playback from "../playback.js";
import type * as recordingHttp from "../recordingHttp.js";
import type * as recordingSchema from "../recordingSchema.js";
import type * as recordings from "../recordings.js";
import type * as rooms from "../rooms.js";
import type * as sanitize from "../sanitize.js";
import type * as settings from "../settings.js";
import type * as sip from "../sip.js";
import type * as sync from "../sync.js";
import type * as tokens from "../tokens.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";
import { anyApi, componentsGeneric } from "convex/server";

const fullApi: ApiFromModules<{
  agents: typeof agents;
  connectors: typeof connectors;
  crons: typeof crons;
  events: typeof events;
  http: typeof http;
  limits: typeof limits;
  lk: typeof lk;
  media: typeof media;
  mediaSchema: typeof mediaSchema;
  pages: typeof pages;
  participants: typeof participants;
  playback: typeof playback;
  recordingHttp: typeof recordingHttp;
  recordingSchema: typeof recordingSchema;
  recordings: typeof recordings;
  rooms: typeof rooms;
  sanitize: typeof sanitize;
  settings: typeof settings;
  sip: typeof sip;
  sync: typeof sync;
  tokens: typeof tokens;
}> = anyApi as any;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
> = anyApi as any;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
> = anyApi as any;

export const components = componentsGeneric() as unknown as {
  roomRefresh: import("@convex-dev/workpool/_generated/component.js").ComponentApi<"roomRefresh">;
};
