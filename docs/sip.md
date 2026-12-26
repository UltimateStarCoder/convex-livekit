# SIP trunks, routing and calls

Use these methods inside trusted Convex actions. Set up your telephony provider
and LiveKit SIP service first. LiveKit owns the configuration. The component
returns summaries on demand and writes no SIP credentials to its tables.

Restrict trunk and dispatch rule management to administrators. Before dialing or
transferring, authorize the room, trunk and destination, apply a rate limit, and
check your spending policy. Both operations can incur telephone charges. If a
request times out, check LiveKit for an existing call before trying again. The
component automatically retries only reads.

## Configure an outbound trunk

Declare `SIP_USERNAME` and `SIP_PASSWORD` as `v.string()` in your app's
`defineApp({ env: ... })` and set them on the target Convex deployment. Keep the
credentials in the server environment and pass them to the component only when
provisioning or rotating the trunk. Avoid logging the action arguments.

Replace the example address and numbers with your provider's settings. This
example assumes your provider supports TLS signaling and encrypted media.

```ts
import { LiveKit } from "convex-livekit";
import { components } from "./_generated/api.js";
import { env, internalAction } from "./_generated/server.js";

const livekit = new LiveKit(components.convexLivekit);

export const provisionOutbound = internalAction({
  args: {},
  handler: async (ctx) => {
    const trunk = await livekit.createSipOutboundTrunk(ctx, {
      name: "Support",
      address: "gateway.example.org:5061",
      numbers: ["+12025550100"],
      transport: "SIP_TRANSPORT_TLS",
      media: { encryption: "SIP_MEDIA_ENCRYPT_REQUIRE" },
      auth: { username: env.SIP_USERNAME, password: env.SIP_PASSWORD },
    });
    return trunk.sipTrunkId;
  },
});
```

Provision once and save the returned `sipTrunkId`. Use
`updateSipOutboundTrunk(ctx, { sipTrunkId, auth })` to rotate credentials. The
username and password must be supplied together. Create, update and list
operations return only the trunk ID, name and phone numbers for each trunk.

## Route inbound calls

Use your provider's signaling addresses in the inbound allowlist. The sample
routes each call to a separate room and dispatches a registered agent there.

```ts
const inbound = await livekit.createSipInboundTrunk(ctx, {
  name: "Support inbound",
  numbers: ["+12025550100"],
  allowedAddresses: ["192.0.2.0/24"],
});
const route = await livekit.createSipDispatchRule(ctx, {
  name: "Support queue",
  trunkIds: [inbound.sipTrunkId],
  rule: { type: "individual", roomPrefix: "support-" },
  hidePhoneNumber: true,
  roomConfig: { agents: [{ agentName: "support" }] },
});
```

Use `{ type: "direct", roomName }` for a shared room or
`{ type: "callee", roomPrefix, randomize: true }` for routing based on the
called number. Each rule accepts an optional numeric `pin` string. Keep PINs in
the app's server environment. Rule summaries include `sipDispatchRuleId`,
`name`, `trunkIds` and `hidePhoneNumber`.

Supply at least one trunk ID when creating a rule or changing its trunk list.
Supplying a new `rule` replaces the entire routing definition, including its
PIN. For other changes, pass only the fields to update. Arrays replace existing
lists. An empty `allowedNumbers` or `allowedAddresses` clears that restriction,
which can widen access.

```ts
await livekit.updateSipInboundTrunk(ctx, {
  sipTrunkId: inbound.sipTrunkId,
  allowedAddresses: ["192.0.2.128/25"],
});
await livekit.updateSipDispatchRule(ctx, {
  sipDispatchRuleId: route.sipDispatchRuleId,
  name: "Priority support",
});
```

## Dial and transfer

Choose a unique participant identity for each call. The destination and optional
`sipNumber` caller ID accept digits with an optional leading plus. Duration
settings use positive whole seconds. With `waitUntilAnswered` enabled, the
action waits for an answer or failure before returning.

```ts
const call = await livekit.createSipParticipant(ctx, {
  sipTrunkId,
  roomName: "support-42",
  participantIdentity: "caller-42",
  sipCallTo: "+12025550123",
  ringingTimeoutSeconds: 25,
  maxCallDurationSeconds: 900,
  waitUntilAnswered: true,
});

// In a later action, transfer the connected caller.
await livekit.transferSipParticipant(ctx, {
  roomName: call.roomName,
  participantIdentity: call.participantIdentity,
  transferTo: "sip:staff@example.org",
});
```

Transfers accept a simple `sip:user@host`, `sips:user@host` or
`tel:+12025550123` destination supported by your provider. The component
requests the SIP calling grant for both operations and adds room administration
for the source room on transfer.

## Sensitive input on LiveKit Cloud

Enable this explicitly for an answered SIP call after authorizing access to that
call. Use the `sipCallId` returned by `createSipParticipant` or the
participant's `sip.callID` attribute. LiveKit silences the caller's voice while
any sensitive input is active. Only participants granted
`canReceiveSensitiveData: ["call_input"]` can receive the keypad digits. The
component returns input IDs only.

```ts
const { sipCallId } = call;
if (!sipCallId) throw new Error("SIP call ID required");
const { sensitiveInputId } = await livekit.startSipSensitiveInput(ctx, {
  sipCallId,
});
try {
  // Complete the authorized operation with the trusted recipient.
} finally {
  await livekit.stopSipSensitiveInput(ctx, { sipCallId, sensitiveInputId });
}
```

If a request times out, check
`await livekit.listSipSensitiveInputs(ctx, { sipCallId })` before proceeding.
Stop only the input your operation started. The caller's voice stays muted until
every active input has stopped.

## Inspect and retire resources

Use `listSipInboundTrunks`, `listSipOutboundTrunks` or `listSipDispatchRules`
with `(ctx, { limit: 50 })`. Each returns an array. Pass the last item's ID as
`afterId` for the next page. The default page size is 100 and the maximum
is 500. All three support `trunkIds`. Trunk lists also support `numbers` and
rule lists accept `dispatchRuleIds`.

Remove obsolete routes before removing trunks. These operations change live
routing and return `null` on success.

```ts
await livekit.deleteSipDispatchRule(ctx, {
  sipDispatchRuleId: route.sipDispatchRuleId,
});
await livekit.deleteSipTrunk(ctx, { sipTrunkId: inbound.sipTrunkId });
```
