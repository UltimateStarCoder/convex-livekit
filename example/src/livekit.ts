// Keep the full SDK's browser shims while loading only the room features
// this demo uses. Named exports let Vite drop unused LiveKit extensions.
import "webrtc-adapter";
export {
  ConnectionState,
  CoreRoom,
  DisconnectReason,
  RoomEvent,
} from "livekit-client/core";
