# WhatsApp and Twilio calls

Use the
[LiveKit Connector API](https://docs.livekit.io/reference/server-sdk-js/classes/ConnectorClient.html)
from trusted Convex actions. Check access to the room and call, verify provider
webhooks, and authorize outbound destinations before invoking these methods.
Calling a real number can incur charges. The component requests LiveKit's
`roomCreate` grant for each call. It does not automatically retry writes.

## WhatsApp

Set `LIVEKIT_WHATSAPP_API_KEY` on the Convex deployment and pass it through the
component's environment configuration. Only the backend needs this key. Use your
WhatsApp business phone number ID and configured Cloud API version.

For an outbound call, start dialing and save the returned `whatsappCallId`. When
Meta sends the session description, forward it to LiveKit.

```ts
const business = { whatsappPhoneNumberId, whatsappCloudApiVersion, roomName };
const { whatsappCallId } = await livekit.dialWhatsAppCall(ctx, {
  ...business,
  whatsappToPhoneNumber,
  ringingTimeoutSeconds: 30,
  agents: [{ agentName: "operator" }],
});

// In the verified answer webhook handler
await livekit.connectWhatsAppCall(ctx, { whatsappCallId, sdp: answer });
```

For an inbound call, forward Meta's call ID and SDP offer. The session
description has `type` and `sdp` string fields.

```ts
await livekit.acceptWhatsAppCall(ctx, {
  ...business,
  whatsappCallId,
  sdp: offer,
  waitUntilAnswered: true,
});
```

Use `await livekit.disconnectWhatsAppCall(ctx, { whatsappCallId })` to end the
call from your business. For a user hangup, set `disconnectReason` to
`"USER_INITIATED"` to notify LiveKit without sending a business API key.

## Twilio

Pass the returned `connectUrl` directly to the trusted Twilio Media Streams
integration. Treat this URL as private. Keep the LiveKit `callId` for subsequent
operations. Use `"TWILIO_CALL_DIRECTION_OUTBOUND"` for outbound calls.

```ts
const { connectUrl, callId } = await livekit.connectTwilioCall(ctx, {
  roomName,
  twilioCallDirection: "TWILIO_CALL_DIRECTION_INBOUND",
  participantIdentity: "caller-42",
});
```

## Sensitive input on LiveKit Cloud

Provide exactly one call identifier. For Twilio, use the LiveKit `callId`
returned above. Twilio's own CallSid is a separate identifier. For WhatsApp, use
`const call = { whatsappCallId }`. The component only returns the input IDs.

```ts
const call = { twilioCallId: callId };
const { sensitiveInputId } = await livekit.startConnectorSensitiveInput(ctx, {
  call,
});
try {
  const active = await livekit.listConnectorSensitiveInputs(ctx, { call });
  // Perform the authorized operation while the input is active.
} finally {
  await livekit.stopConnectorSensitiveInput(ctx, { call, sensitiveInputId });
}
```
