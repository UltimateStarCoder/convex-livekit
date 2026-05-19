import { httpActionGeneric } from "convex/server";
import type {
  GenericActionCtx,
  GenericDataModel,
  GenericMutationCtx,
  GenericQueryCtx,
  HttpRouter,
} from "convex/server";
import type { ComponentApi } from "../component/_generated/component.js";

type RunQueryCtx =
  | Pick<GenericQueryCtx<GenericDataModel>, "runQuery">
  | Pick<GenericMutationCtx<GenericDataModel>, "runQuery">
  | Pick<GenericActionCtx<GenericDataModel>, "runQuery">;
type RunActionCtx = Pick<
  GenericActionCtx<GenericDataModel>,
  "runQuery" | "runMutation" | "runAction"
>;

type Credentials = {
  url: string;
  apiKey: string;
  apiSecret: string;
};

export type LiveKitOptions = Partial<Credentials>;

export type TokenGrant = {
  room?: string;
  roomJoin?: boolean;
  roomList?: boolean;
  roomRecord?: boolean;
  roomAdmin?: boolean;
  roomCreate?: boolean;
  ingressAdmin?: boolean;
  canPublish?: boolean;
  canSubscribe?: boolean;
  canPublishData?: boolean;
  canPublishSources?: string[];
  canUpdateOwnMetadata?: boolean;
  hidden?: boolean;
  recorder?: boolean;
  agent?: boolean;
};

export type AgentDispatchSpec = {
  agentName: string;
  metadata?: string;
};

export type MintTokenArgs = {
  identity: string;
  name?: string;
  metadata?: string;
  attributes?: Record<string, string>;
  ttlSeconds?: number;
  grant?: TokenGrant;
  agentDispatch?: AgentDispatchSpec[];
  roomConfigRoomName?: string;
};

/**
 * App-facing client for the convex-livekit component. Captures LiveKit
 * credentials (from env or explicit args) once and exposes thin helpers
 * around the component's queries and actions.
 *
 * Construct it once in your Convex module, then call the methods inside
 * your own queries, mutations, or actions.
 */
export class LiveKit {
  private readonly component: ComponentApi;
  private readonly options: LiveKitOptions;

  constructor(component: ComponentApi, options: LiveKitOptions = {}) {
    this.component = component;
    this.options = options;
  }

  private creds(): Credentials {
    const url = this.options.url ?? process.env.LIVEKIT_URL;
    const apiKey = this.options.apiKey ?? process.env.LIVEKIT_API_KEY;
    const apiSecret =
      this.options.apiSecret ?? process.env.LIVEKIT_API_SECRET;
    if (!url || !apiKey || !apiSecret) {
      throw new Error(
        "LiveKit credentials missing. Set LIVEKIT_URL, LIVEKIT_API_KEY, and " +
          "LIVEKIT_API_SECRET as Convex environment variables, or pass them " +
          "explicitly to the LiveKit constructor.",
      );
    }
    return { url, apiKey, apiSecret };
  }

  /** Public access to component API for advanced/typed callers. */
  get api(): ComponentApi {
    return this.component;
  }

  // -- Token minting -------------------------------------------------------

  async mintToken(ctx: RunActionCtx, args: MintTokenArgs) {
    const { apiKey, apiSecret } = this.creds();
    return await ctx.runAction(this.component.tokens.mint, {
      apiKey,
      apiSecret,
      identity: args.identity,
      name: args.name,
      metadata: args.metadata,
      attributes: args.attributes,
      ttlSeconds: args.ttlSeconds,
      videoGrant: args.grant,
      agentDispatch: args.agentDispatch,
      roomConfigRoomName: args.roomConfigRoomName,
    });
  }

  // -- Reactive room state -------------------------------------------------

  async getRoom(ctx: RunQueryCtx, name: string) {
    return await ctx.runQuery(this.component.rooms.get, { name });
  }

  async listRooms(ctx: RunQueryCtx, limit?: number) {
    return await ctx.runQuery(this.component.rooms.list, { limit });
  }

  async listParticipants(ctx: RunQueryCtx, roomName: string, limit?: number) {
    return await ctx.runQuery(this.component.participants.list, {
      roomName,
      limit,
    });
  }

  async getParticipant(
    ctx: RunQueryCtx,
    roomName: string,
    identity: string,
  ) {
    return await ctx.runQuery(this.component.participants.get, {
      roomName,
      identity,
    });
  }

  async listEvents(
    ctx: RunQueryCtx,
    opts: { roomName?: string; limit?: number } = {},
  ) {
    return await ctx.runQuery(this.component.events.list, opts);
  }

  // -- Room admin (server-side actions) ------------------------------------

  async createRoom(
    ctx: RunActionCtx,
    args: {
      name: string;
      emptyTimeout?: number;
      departureTimeout?: number;
      maxParticipants?: number;
      metadata?: string;
    },
  ) {
    const { url, apiKey, apiSecret } = this.creds();
    return await ctx.runAction(this.component.rooms.createRoom, {
      livekitUrl: url,
      apiKey,
      apiSecret,
      ...args,
    });
  }

  async deleteRoom(ctx: RunActionCtx, name: string) {
    const { url, apiKey, apiSecret } = this.creds();
    await ctx.runAction(this.component.rooms.deleteRoom, {
      livekitUrl: url,
      apiKey,
      apiSecret,
      name,
    });
  }

  async sendData(
    ctx: RunActionCtx,
    args: {
      roomName: string;
      data: ArrayBuffer;
      kind: "reliable" | "lossy";
      destinationIdentities?: string[];
      topic?: string;
    },
  ) {
    const { url, apiKey, apiSecret } = this.creds();
    await ctx.runAction(this.component.rooms.sendData, {
      livekitUrl: url,
      apiKey,
      apiSecret,
      ...args,
    });
  }

  async updateRoomMetadata(
    ctx: RunActionCtx,
    args: { roomName: string; metadata: string },
  ) {
    const { url, apiKey, apiSecret } = this.creds();
    await ctx.runAction(this.component.rooms.updateRoomMetadata, {
      livekitUrl: url,
      apiKey,
      apiSecret,
      ...args,
    });
  }

  // -- Participant admin ---------------------------------------------------

  async removeParticipant(
    ctx: RunActionCtx,
    args: { roomName: string; identity: string },
  ) {
    const { url, apiKey, apiSecret } = this.creds();
    await ctx.runAction(this.component.participants.removeParticipant, {
      livekitUrl: url,
      apiKey,
      apiSecret,
      ...args,
    });
  }

  async mutePublishedTrack(
    ctx: RunActionCtx,
    args: {
      roomName: string;
      identity: string;
      trackSid: string;
      muted: boolean;
    },
  ) {
    const { url, apiKey, apiSecret } = this.creds();
    await ctx.runAction(this.component.participants.mutePublishedTrack, {
      livekitUrl: url,
      apiKey,
      apiSecret,
      ...args,
    });
  }

  async updateParticipant(
    ctx: RunActionCtx,
    args: {
      roomName: string;
      identity: string;
      metadata?: string;
      name?: string;
      attributes?: Record<string, string>;
      permission?: {
        canSubscribe?: boolean;
        canPublish?: boolean;
        canPublishData?: boolean;
        canUpdateMetadata?: boolean;
        hidden?: boolean;
      };
    },
  ) {
    const { url, apiKey, apiSecret } = this.creds();
    await ctx.runAction(this.component.participants.updateParticipant, {
      livekitUrl: url,
      apiKey,
      apiSecret,
      ...args,
    });
  }

  // -- Webhook ingestion (called from the app's http.ts wrapper) -----------

  /**
   * Internal: verify and ingest a raw webhook request. The HTTP route is
   * registered by `registerRoutes` below, which calls this with the raw
   * body and Authorization header from the request.
   */
  async ingestWebhook(
    ctx: RunActionCtx,
    args: { body: string; authHeader: string },
  ) {
    const { apiKey, apiSecret } = this.creds();
    return await ctx.runAction(this.component.events.ingest, {
      apiKey,
      apiSecret,
      body: args.body,
      authHeader: args.authHeader,
    });
  }

  async healthCheck(ctx: RunActionCtx) {
    const { url, apiKey, apiSecret } = this.creds();
    return await ctx.runAction(this.component.rooms.healthCheck, {
      livekitUrl: url,
      apiKey,
      apiSecret,
    });
  }

  async reconcileRooms(ctx: RunActionCtx) {
    const { url, apiKey, apiSecret } = this.creds();
    return await ctx.runAction(this.component.rooms.reconcileRooms, {
      livekitUrl: url,
      apiKey,
      apiSecret,
    });
  }
}

/**
 * Register the LiveKit webhook receiver on your app's http router. Mount this
 * from `convex/http.ts`. The route verifies LiveKit's signed Authorization
 * header before persisting the event into Convex.
 *
 * @example
 * ```ts
 * // convex/http.ts
 * import { httpRouter } from "convex/server";
 * import { registerRoutes } from "convex-livekit";
 * import { components } from "./_generated/api";
 *
 * const http = httpRouter();
 * registerRoutes(http, components.convexLivekit, { path: "/livekit/webhook" });
 * export default http;
 * ```
 */
export function registerRoutes(
  http: HttpRouter,
  component: ComponentApi,
  options: {
    path?: string;
    url?: string;
    apiKey?: string;
    apiSecret?: string;
  } = {},
) {
  const path = options.path ?? "/livekit/webhook";
  const client = new LiveKit(component, {
    url: options.url,
    apiKey: options.apiKey,
    apiSecret: options.apiSecret,
  });

  http.route({
    path,
    method: "POST",
    handler: httpActionGeneric(async (ctx, request) => {
      const authHeader = request.headers.get("Authorization") ?? "";
      if (!authHeader) {
        return new Response(
          JSON.stringify({ error: "missing Authorization header" }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        );
      }
      const body = await request.text();
      try {
        const result = await client.ingestWebhook(ctx, { body, authHeader });
        return new Response(JSON.stringify(result), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return new Response(
          JSON.stringify({ error: "webhook verification failed", message }),
          { status: 401, headers: { "Content-Type": "application/json" } },
        );
      }
    }),
  });
}

export type { ComponentApi };
