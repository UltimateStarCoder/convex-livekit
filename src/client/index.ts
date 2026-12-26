import type {
  FunctionArgs,
  GenericActionCtx,
  GenericDataModel,
  GenericQueryCtx,
} from "convex/server";
import type { ComponentApi } from "../component/_generated/component.js";

type RunQueryCtx = Pick<GenericQueryCtx<GenericDataModel>, "runQuery">;
type RunActionCtx = Pick<GenericActionCtx<GenericDataModel>, "runAction">;

type MintArgs = FunctionArgs<ComponentApi["tokens"]["mint"]>;
export type TokenGrant = NonNullable<MintArgs["videoGrant"]>;
export type RoomConfig = NonNullable<MintArgs["roomConfig"]>;
export type AgentDispatchSpec = NonNullable<RoomConfig["agents"]>[number];
export type MintTokenArgs = Omit<MintArgs, "videoGrant"> & {
  grant?: TokenGrant;
};

/**
 * Use the configured component instance from your own authorized Convex
 * functions. LiveKit credentials stay inside the component.
 */
export class LiveKit {
  readonly api: ComponentApi;

  constructor(component: ComponentApi) {
    this.api = component;
  }

  mintToken(ctx: RunActionCtx, { grant, ...args }: MintTokenArgs) {
    return ctx.runAction(this.api.tokens.mint, { ...args, videoGrant: grant });
  }

  getRoom(ctx: RunQueryCtx, name: string) {
    return ctx.runQuery(this.api.rooms.get, { name });
  }

  listRooms(ctx: RunQueryCtx, limit?: number) {
    return ctx.runQuery(this.api.rooms.list, { limit });
  }

  listParticipants(ctx: RunQueryCtx, roomName: string, limit?: number) {
    return ctx.runQuery(this.api.participants.list, { roomName, limit });
  }

  getParticipant(ctx: RunQueryCtx, roomName: string, identity: string) {
    return ctx.runQuery(this.api.participants.get, { roomName, identity });
  }

  listEvents(
    ctx: RunQueryCtx,
    opts: FunctionArgs<ComponentApi["events"]["list"]> = {},
  ) {
    return ctx.runQuery(this.api.events.list, opts);
  }

  createRoom(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["rooms"]["createRoom"]>,
  ) {
    return ctx.runAction(this.api.rooms.createRoom, args);
  }

  deleteRoom(ctx: RunActionCtx, name: string) {
    return ctx.runAction(this.api.rooms.deleteRoom, { name });
  }

  sendData(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["rooms"]["sendData"]>,
  ) {
    return ctx.runAction(this.api.rooms.sendData, args);
  }

  updateRoomMetadata(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["rooms"]["updateRoomMetadata"]>,
  ) {
    return ctx.runAction(this.api.rooms.updateRoomMetadata, args);
  }

  removeParticipant(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["participants"]["removeParticipant"]>,
  ) {
    return ctx.runAction(this.api.participants.removeParticipant, args);
  }

  mutePublishedTrack(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["participants"]["mutePublishedTrack"]>,
  ) {
    return ctx.runAction(this.api.participants.mutePublishedTrack, args);
  }

  /** LiveKit replaces permissions as a unit. Omit permission to leave it unchanged. */
  updateParticipant(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["participants"]["updateParticipant"]>,
  ) {
    return ctx.runAction(this.api.participants.updateParticipant, args);
  }

  healthCheck(ctx: RunActionCtx) {
    return ctx.runAction(this.api.rooms.healthCheck, {});
  }

  reconcileRooms(ctx: RunActionCtx) {
    return ctx.runAction(this.api.rooms.reconcileRooms, {});
  }
}

export type { ComponentApi };
