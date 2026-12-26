import type {
  FunctionArgs,
  GenericActionCtx,
  GenericDataModel,
  GenericQueryCtx,
  GenericMutationCtx,
} from "convex/server";
import type { ComponentApi } from "../component/_generated/component.js";

type RunQueryCtx = Pick<GenericQueryCtx<GenericDataModel>, "runQuery">;
type RunMutationCtx = Pick<GenericMutationCtx<GenericDataModel>, "runMutation">;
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

  listLiveRooms(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["rooms"]["listLive"]> = {},
  ) {
    return ctx.runAction(this.api.rooms.listLive, args);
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

  /** Create a new room with automatic cloud recording after authorizing consent. */
  createRecordedRoom(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["recordings"]["createRoom"]>,
  ) {
    return ctx.runAction(this.api.recordings.createRoom, args);
  }

  getRecording(ctx: RunQueryCtx, recordingId: string) {
    return ctx.runQuery(this.api.recordings.get, { recordingId });
  }

  paginateRecordings(
    ctx: RunQueryCtx,
    args: FunctionArgs<ComponentApi["recordings"]["list"]>,
  ) {
    return ctx.runQuery(this.api.recordings.list, args);
  }

  /** Authorize the viewer first. Anyone with the URL can play it until expiry. */
  getRecordingPlayback(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["recordings"]["playback"]>,
  ) {
    return ctx.runAction(this.api.recordings.playback, args);
  }

  deleteRecording(ctx: RunMutationCtx, recordingId: string) {
    return ctx.runMutation(this.api.recordings.remove, { recordingId });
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

  getLiveParticipant(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["participants"]["getLiveParticipant"]>,
  ) {
    return ctx.runAction(this.api.participants.getLiveParticipant, args);
  }

  listLiveParticipants(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["participants"]["listLiveParticipants"]>,
  ) {
    return ctx.runAction(this.api.participants.listLiveParticipants, args);
  }

  moveParticipant(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["participants"]["moveParticipant"]>,
  ) {
    return ctx.runAction(this.api.participants.moveParticipant, args);
  }

  forwardParticipant(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["participants"]["forwardParticipant"]>,
  ) {
    return ctx.runAction(this.api.participants.forwardParticipant, args);
  }

  updateSubscriptions(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["participants"]["updateSubscriptions"]>,
  ) {
    return ctx.runAction(this.api.participants.updateSubscriptions, args);
  }

  createDispatch(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["agents"]["createDispatch"]>,
  ) {
    return ctx.runAction(this.api.agents.createDispatch, args);
  }

  listDispatch(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["agents"]["listDispatch"]>,
  ) {
    return ctx.runAction(this.api.agents.listDispatch, args);
  }

  getDispatch(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["agents"]["getDispatch"]>,
  ) {
    return ctx.runAction(this.api.agents.getDispatch, args);
  }

  deleteDispatch(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["agents"]["deleteDispatch"]>,
  ) {
    return ctx.runAction(this.api.agents.deleteDispatch, args);
  }

  getMediaSession(
    ctx: RunQueryCtx,
    args: FunctionArgs<ComponentApi["media"]["getMediaSession"]>,
  ) {
    return ctx.runQuery(this.api.media.getMediaSession, args);
  }

  listMediaSessions(
    ctx: RunQueryCtx,
    args: FunctionArgs<ComponentApi["media"]["listMediaSessions"]>,
  ) {
    return ctx.runQuery(this.api.media.listMediaSessions, args);
  }

  listEgress(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["listEgress"]>,
  ) {
    return ctx.runAction(this.api.media.listEgress, args);
  }

  listIngress(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["listIngress"]>,
  ) {
    return ctx.runAction(this.api.media.listIngress, args);
  }

  getEgress(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["getEgress"]>,
  ) {
    return ctx.runAction(this.api.media.getEgress, args);
  }

  getIngress(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["getIngress"]>,
  ) {
    return ctx.runAction(this.api.media.getIngress, args);
  }

  startRoomCompositeEgress(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["startRoomCompositeEgress"]>,
  ) {
    return ctx.runAction(this.api.media.startRoomCompositeEgress, args);
  }

  startTrackCompositeEgress(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["startTrackCompositeEgress"]>,
  ) {
    return ctx.runAction(this.api.media.startTrackCompositeEgress, args);
  }

  startTrackEgress(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["startTrackEgress"]>,
  ) {
    return ctx.runAction(this.api.media.startTrackEgress, args);
  }

  startWebEgress(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["startWebEgress"]>,
  ) {
    return ctx.runAction(this.api.media.startWebEgress, args);
  }

  startParticipantEgress(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["startParticipantEgress"]>,
  ) {
    return ctx.runAction(this.api.media.startParticipantEgress, args);
  }

  updateEgressLayout(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["updateEgressLayout"]>,
  ) {
    return ctx.runAction(this.api.media.updateEgressLayout, args);
  }

  updateEgressStream(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["updateEgressStream"]>,
  ) {
    return ctx.runAction(this.api.media.updateEgressStream, args);
  }

  stopEgress(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["stopEgress"]>,
  ) {
    return ctx.runAction(this.api.media.stopEgress, args);
  }

  createIngress(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["createIngress"]>,
  ) {
    return ctx.runAction(this.api.media.createIngress, args);
  }

  updateIngress(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["updateIngress"]>,
  ) {
    return ctx.runAction(this.api.media.updateIngress, args);
  }

  deleteIngress(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["media"]["deleteIngress"]>,
  ) {
    return ctx.runAction(this.api.media.deleteIngress, args);
  }

  createSipInboundTrunk(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["createSipInboundTrunk"]>,
  ) {
    return ctx.runAction(this.api.sip.createSipInboundTrunk, args);
  }

  createSipOutboundTrunk(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["createSipOutboundTrunk"]>,
  ) {
    return ctx.runAction(this.api.sip.createSipOutboundTrunk, args);
  }

  listSipInboundTrunks(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["listSipInboundTrunks"]>,
  ) {
    return ctx.runAction(this.api.sip.listSipInboundTrunks, args);
  }

  listSipOutboundTrunks(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["listSipOutboundTrunks"]>,
  ) {
    return ctx.runAction(this.api.sip.listSipOutboundTrunks, args);
  }

  updateSipInboundTrunk(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["updateSipInboundTrunk"]>,
  ) {
    return ctx.runAction(this.api.sip.updateSipInboundTrunk, args);
  }

  updateSipOutboundTrunk(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["updateSipOutboundTrunk"]>,
  ) {
    return ctx.runAction(this.api.sip.updateSipOutboundTrunk, args);
  }

  deleteSipTrunk(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["deleteSipTrunk"]>,
  ) {
    return ctx.runAction(this.api.sip.deleteSipTrunk, args);
  }

  createSipDispatchRule(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["createSipDispatchRule"]>,
  ) {
    return ctx.runAction(this.api.sip.createSipDispatchRule, args);
  }

  updateSipDispatchRule(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["updateSipDispatchRule"]>,
  ) {
    return ctx.runAction(this.api.sip.updateSipDispatchRule, args);
  }

  listSipDispatchRules(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["listSipDispatchRules"]>,
  ) {
    return ctx.runAction(this.api.sip.listSipDispatchRules, args);
  }

  deleteSipDispatchRule(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["deleteSipDispatchRule"]>,
  ) {
    return ctx.runAction(this.api.sip.deleteSipDispatchRule, args);
  }

  startSipSensitiveInput(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["startSipSensitiveInput"]>,
  ) {
    return ctx.runAction(this.api.sip.startSipSensitiveInput, args);
  }

  stopSipSensitiveInput(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["stopSipSensitiveInput"]>,
  ) {
    return ctx.runAction(this.api.sip.stopSipSensitiveInput, args);
  }

  listSipSensitiveInputs(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["listSipSensitiveInputs"]>,
  ) {
    return ctx.runAction(this.api.sip.listSipSensitiveInputs, args);
  }

  createSipParticipant(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["createSipParticipant"]>,
  ) {
    return ctx.runAction(this.api.sip.createSipParticipant, args);
  }

  transferSipParticipant(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["sip"]["transferSipParticipant"]>,
  ) {
    return ctx.runAction(this.api.sip.transferSipParticipant, args);
  }

  dialWhatsAppCall(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["connectors"]["dialWhatsAppCall"]>,
  ) {
    return ctx.runAction(this.api.connectors.dialWhatsAppCall, args);
  }

  acceptWhatsAppCall(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["connectors"]["acceptWhatsAppCall"]>,
  ) {
    return ctx.runAction(this.api.connectors.acceptWhatsAppCall, args);
  }

  connectWhatsAppCall(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["connectors"]["connectWhatsAppCall"]>,
  ) {
    return ctx.runAction(this.api.connectors.connectWhatsAppCall, args);
  }

  disconnectWhatsAppCall(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["connectors"]["disconnectWhatsAppCall"]>,
  ) {
    return ctx.runAction(this.api.connectors.disconnectWhatsAppCall, args);
  }

  connectTwilioCall(
    ctx: RunActionCtx,
    args: FunctionArgs<ComponentApi["connectors"]["connectTwilioCall"]>,
  ) {
    return ctx.runAction(this.api.connectors.connectTwilioCall, args);
  }

  startConnectorSensitiveInput(
    ctx: RunActionCtx,
    args: FunctionArgs<
      ComponentApi["connectors"]["startConnectorSensitiveInput"]
    >,
  ) {
    return ctx.runAction(
      this.api.connectors.startConnectorSensitiveInput,
      args,
    );
  }

  stopConnectorSensitiveInput(
    ctx: RunActionCtx,
    args: FunctionArgs<
      ComponentApi["connectors"]["stopConnectorSensitiveInput"]
    >,
  ) {
    return ctx.runAction(this.api.connectors.stopConnectorSensitiveInput, args);
  }

  listConnectorSensitiveInputs(
    ctx: RunActionCtx,
    args: FunctionArgs<
      ComponentApi["connectors"]["listConnectorSensitiveInputs"]
    >,
  ) {
    return ctx.runAction(
      this.api.connectors.listConnectorSensitiveInputs,
      args,
    );
  }

  paginateRooms(
    ctx: RunQueryCtx,
    args: FunctionArgs<ComponentApi["pages"]["rooms"]>,
  ) {
    return ctx.runQuery(this.api.pages.rooms, args);
  }

  paginateParticipants(
    ctx: RunQueryCtx,
    args: FunctionArgs<ComponentApi["pages"]["participants"]>,
  ) {
    return ctx.runQuery(this.api.pages.participants, args);
  }

  paginateEvents(
    ctx: RunQueryCtx,
    args: FunctionArgs<ComponentApi["pages"]["events"]>,
  ) {
    return ctx.runQuery(this.api.pages.events, args);
  }

  paginateMediaSessions(
    ctx: RunQueryCtx,
    args: FunctionArgs<ComponentApi["pages"]["media"]>,
  ) {
    return ctx.runQuery(this.api.pages.media, args);
  }

  configure(
    ctx: RunMutationCtx,
    args: FunctionArgs<ComponentApi["settings"]["configure"]>,
  ) {
    return ctx.runMutation(this.api.settings.configure, args);
  }

  getSettings(ctx: RunQueryCtx) {
    return ctx.runQuery(this.api.settings.get, {});
  }

  healthCheck(ctx: RunActionCtx) {
    return ctx.runAction(this.api.rooms.healthCheck, {});
  }

  reconcileRooms(ctx: RunActionCtx) {
    return ctx.runAction(this.api.rooms.reconcileRooms, {});
  }
}

export type { ComponentApi };

export { liveKitEvent, type LiveKitEvent } from "../event.js";
