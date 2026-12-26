import { type Infer, type ObjectType, v } from "convex/values";
import { action } from "./_generated/server.js";
import { liveKitRpc, roomConfigValidator } from "./lk.js";
import { listLimit } from "./limits.js";

const strings = v.array(v.string());
const optionalStrings = v.optional(strings);
const optionalText = v.optional(v.string());
const attributes = v.optional(v.record(v.string(), v.string()));
const pagination = { afterId: optionalText, limit: v.optional(v.number()) };

function required(value: string, field: string) {
  if (!value?.trim() || /[\r\n]/.test(value)) {
    throw new Error(`Invalid SIP ${field}`);
  }
  return value;
}

function nonempty(values: string[], field: string) {
  if (!values.length) throw new Error(`SIP ${field} cannot be empty`);
  for (const value of values) required(value, field);
  return values;
}

function ensureChanges(changes: Record<string, unknown>) {
  if (!Object.values(changes).some((value) => value !== undefined)) {
    throw new Error("Provide at least one SIP field to update");
  }
}

const admin = { service: "SIP", sip: { admin: true } } as const;
async function list<T>(
  method:
    "ListSIPInboundTrunk" | "ListSIPOutboundTrunk" | "ListSIPDispatchRule",
  {
    afterId,
    limit,
    ...filters
  }: {
    afterId?: string;
    limit?: number;
    trunkIds?: string[];
    numbers?: string[];
    dispatchRuleIds?: string[];
  },
): Promise<T[]> {
  const size = listLimit(limit, 100);
  if (size === 0) return [];
  const result = await liveKitRpc<{ items?: T[] }>({
    ...admin,
    method,
    body: { ...filters, page: { afterId, limit: size } },
    readOnly: true,
  });
  return (result.items ?? []).slice(0, size);
}

const auth = v.object({ username: v.string(), password: v.string() });
const media = v.optional(
  v.object({
    encryption: v.union(
      v.literal("SIP_MEDIA_ENCRYPT_DISABLE"),
      v.literal("SIP_MEDIA_ENCRYPT_ALLOW"),
      v.literal("SIP_MEDIA_ENCRYPT_REQUIRE"),
    ),
  }),
);
const trunkFields = {
  name: v.string(),
  numbers: strings,
  auth: v.optional(auth),
  media,
  metadata: optionalText,
};
const inbound = {
  allowedAddresses: optionalStrings,
  allowedNumbers: optionalStrings,
};
const transport = v.optional(
  v.union(
    v.literal("SIP_TRANSPORT_AUTO"),
    v.literal("SIP_TRANSPORT_UDP"),
    v.literal("SIP_TRANSPORT_TCP"),
    v.literal("SIP_TRANSPORT_TLS"),
  ),
);
const trunkFilters = {
  ...pagination,
  trunkIds: optionalStrings,
  numbers: optionalStrings,
};
const trunkResult = v.object({
  sipTrunkId: v.string(),
  name: v.string(),
  numbers: strings,
});
type Trunk = Partial<Infer<typeof trunkResult>>;

function trunkSummary({ sipTrunkId, name, numbers }: Trunk) {
  if (!sipTrunkId) throw new Error("Invalid LiveKit SIP trunk response");
  // Never forward provider credentials, headers, or metadata to the caller.
  return { sipTrunkId, name: name ?? "", numbers: numbers ?? [] };
}

function credentials(value?: Infer<typeof auth>) {
  if (!value) return {};
  return {
    authUsername: required(value.username, "username"),
    authPassword: required(value.password, "password"),
  };
}

function trunkAddress(address: string) {
  if (!/^(?:[\w.-]+|\[[a-f\d:]+\])(?::\d{1,5})?$/i.test(address)) {
    throw new Error("Expected a SIP hostname with optional port");
  }
  return address;
}

export const createSipInboundTrunk = action({
  args: { ...trunkFields, ...inbound, krispEnabled: v.optional(v.boolean()) },
  returns: trunkResult,
  handler: async (_ctx, { auth, name, numbers, ...options }) => {
    const trunk = {
      name: required(name, "trunk name"),
      numbers: nonempty(numbers, "numbers"),
      ...credentials(auth),
      ...options,
    };
    return trunkSummary(
      await liveKitRpc<Trunk>({
        ...admin,
        method: "CreateSIPInboundTrunk",
        body: { trunk },
      }),
    );
  },
});

export const createSipOutboundTrunk = action({
  args: { ...trunkFields, address: v.string(), transport },
  returns: trunkResult,
  handler: async (_ctx, { auth, name, numbers, address, ...options }) => {
    const trunk = {
      name: required(name, "trunk name"),
      numbers: nonempty(numbers, "numbers"),
      address: trunkAddress(address),
      ...credentials(auth),
      ...options,
    };
    return trunkSummary(
      await liveKitRpc<Trunk>({
        ...admin,
        method: "CreateSIPOutboundTrunk",
        body: { trunk },
      }),
    );
  },
});

export const listSipInboundTrunks = action({
  args: trunkFilters,
  returns: v.array(trunkResult),
  handler: async (_ctx, args) =>
    (await list<Trunk>("ListSIPInboundTrunk", args)).map(trunkSummary),
});

export const listSipOutboundTrunks = action({
  args: trunkFilters,
  returns: v.array(trunkResult),
  handler: async (_ctx, args) =>
    (await list<Trunk>("ListSIPOutboundTrunk", args)).map(trunkSummary),
});

const trunkPatch = {
  ...trunkFields,
  name: optionalText,
  numbers: optionalStrings,
};
function replaceList(values?: string[]) {
  if (values === undefined) return undefined;
  return values.length
    ? { set: nonempty(values, "allowlist") }
    : { clear: true };
}

async function patchTrunk(
  method: "UpdateSIPInboundTrunk" | "UpdateSIPOutboundTrunk",
  id: string,
  { auth, numbers, name, ...changes }: ObjectType<typeof trunkPatch>,
  options: Record<string, unknown>,
) {
  const update = {
    ...changes,
    ...options,
    ...credentials(auth),
    name: name === undefined ? undefined : required(name, "trunk name"),
    numbers: numbers && { set: nonempty(numbers, "numbers") },
  };
  ensureChanges(update);
  return trunkSummary(
    await liveKitRpc<Trunk>({
      ...admin,
      method,
      body: { sipTrunkId: required(id, "trunk ID"), update },
    }),
  );
}

export const updateSipInboundTrunk = action({
  args: { sipTrunkId: v.string(), ...trunkPatch, ...inbound },
  returns: trunkResult,
  handler: async (
    _ctx,
    { sipTrunkId, allowedAddresses, allowedNumbers, ...changes },
  ) => {
    return patchTrunk("UpdateSIPInboundTrunk", sipTrunkId, changes, {
      allowedAddresses: replaceList(allowedAddresses),
      allowedNumbers: replaceList(allowedNumbers),
    });
  },
});

export const updateSipOutboundTrunk = action({
  args: {
    sipTrunkId: v.string(),
    ...trunkPatch,
    address: optionalText,
    transport,
  },
  returns: trunkResult,
  handler: async (_ctx, { sipTrunkId, address, transport, ...changes }) => {
    return patchTrunk("UpdateSIPOutboundTrunk", sipTrunkId, changes, {
      transport,
      address: address === undefined ? undefined : trunkAddress(address),
    });
  },
});

export const deleteSipTrunk = action({
  args: { sipTrunkId: v.string() },
  returns: v.null(),
  handler: async (_ctx, { sipTrunkId }) => {
    await liveKitRpc({
      ...admin,
      method: "DeleteSIPTrunk",
      body: { sipTrunkId: required(sipTrunkId, "trunk ID") },
    });
    return null;
  },
});

const rule = v.union(
  v.object({
    type: v.literal("direct"),
    roomName: v.string(),
    pin: optionalText,
  }),
  v.object({
    type: v.literal("individual"),
    roomPrefix: v.string(),
    pin: optionalText,
  }),
  v.object({
    type: v.literal("callee"),
    roomPrefix: v.string(),
    randomize: v.optional(v.boolean()),
    pin: optionalText,
  }),
);

function wireRule(value: Infer<typeof rule>) {
  const { pin } = value;
  if (pin !== undefined && !/^\d+$/.test(pin))
    throw new Error("Invalid SIP PIN");
  if (value.type === "direct") {
    return {
      dispatchRuleDirect: {
        roomName: required(value.roomName, "room name"),
        pin,
      },
    };
  }
  const roomPrefix = required(value.roomPrefix, "room prefix");
  return value.type === "individual"
    ? { dispatchRuleIndividual: { roomPrefix, pin } }
    : { dispatchRuleCallee: { roomPrefix, pin, randomize: value.randomize } };
}

const dispatchResult = v.object({
  sipDispatchRuleId: v.string(),
  name: v.string(),
  trunkIds: strings,
  hidePhoneNumber: v.boolean(),
});
type Dispatch = Partial<Infer<typeof dispatchResult>>;

function dispatchSummary({
  sipDispatchRuleId,
  name,
  trunkIds,
  hidePhoneNumber,
}: Dispatch) {
  if (!sipDispatchRuleId)
    throw new Error("Invalid LiveKit SIP dispatch response");
  return {
    sipDispatchRuleId,
    name: name ?? "",
    trunkIds: trunkIds ?? [],
    hidePhoneNumber: hidePhoneNumber ?? false,
  };
}

export const createSipDispatchRule = action({
  args: {
    name: optionalText,
    rule,
    trunkIds: strings,
    hidePhoneNumber: v.optional(v.boolean()),
    inboundNumbers: optionalStrings,
    numbers: optionalStrings,
    metadata: optionalText,
    attributes,
    roomPreset: optionalText,
    roomConfig: v.optional(roomConfigValidator),
  },
  returns: dispatchResult,
  handler: async (_ctx, { rule, trunkIds, ...options }) => {
    const dispatchRule = {
      ...options,
      rule: wireRule(rule),
      trunkIds: nonempty(trunkIds, "trunk IDs"),
    };
    return dispatchSummary(
      await liveKitRpc<Dispatch>({
        ...admin,
        method: "CreateSIPDispatchRule",
        body: { dispatchRule },
      }),
    );
  },
});

export const updateSipDispatchRule = action({
  args: {
    sipDispatchRuleId: v.string(),
    name: optionalText,
    trunkIds: optionalStrings,
    rule: v.optional(rule),
    metadata: optionalText,
    attributes,
  },
  returns: dispatchResult,
  handler: async (_ctx, { sipDispatchRuleId, trunkIds, rule, ...options }) => {
    const update = {
      ...options,
      rule: rule && wireRule(rule),
      trunkIds: trunkIds && { set: nonempty(trunkIds, "trunk IDs") },
    };
    ensureChanges(update);
    return dispatchSummary(
      await liveKitRpc<Dispatch>({
        ...admin,
        method: "UpdateSIPDispatchRule",
        body: {
          sipDispatchRuleId: required(sipDispatchRuleId, "dispatch rule ID"),
          update,
        },
      }),
    );
  },
});

export const listSipDispatchRules = action({
  args: {
    ...pagination,
    trunkIds: optionalStrings,
    dispatchRuleIds: optionalStrings,
  },
  returns: v.array(dispatchResult),
  handler: async (_ctx, args) =>
    (await list<Dispatch>("ListSIPDispatchRule", args)).map(dispatchSummary),
});

export const deleteSipDispatchRule = action({
  args: { sipDispatchRuleId: v.string() },
  returns: v.null(),
  handler: async (_ctx, { sipDispatchRuleId }) => {
    await liveKitRpc({
      ...admin,
      method: "DeleteSIPDispatchRule",
      body: {
        sipDispatchRuleId: required(sipDispatchRuleId, "dispatch rule ID"),
      },
    });
    return null;
  },
});

const participant = {
  roomName: v.string(),
  participantIdentity: v.string(),
};
const callResult = v.object({
  ...participant,
  participantId: optionalText,
  sipCallId: optionalText,
});
const calling = { service: "SIP", sip: { call: true } } as const;

function duration(seconds?: number) {
  if (seconds === undefined) return undefined;
  if (!Number.isSafeInteger(seconds) || seconds < 1) {
    throw new Error("SIP duration must be a positive integer in seconds");
  }
  return `${seconds}s`;
}

function phone(number: string) {
  if (!/^\+?\d+$/.test(number)) throw new Error("Invalid SIP phone number");
  return number;
}

export const createSipParticipant = action({
  args: {
    ...participant,
    sipTrunkId: v.string(),
    sipCallTo: v.string(),
    sipNumber: optionalText,
    participantName: optionalText,
    participantAttributes: attributes,
    participantMetadata: optionalText,
    hidePhoneNumber: v.optional(v.boolean()),
    krispEnabled: v.optional(v.boolean()),
    waitUntilAnswered: v.optional(v.boolean()),
    ringingTimeoutSeconds: v.optional(v.number()),
    maxCallDurationSeconds: v.optional(v.number()),
    media,
  },
  returns: callResult,
  handler: async (
    _ctx,
    { ringingTimeoutSeconds, maxCallDurationSeconds, ...args },
  ) => {
    required(args.roomName, "room name");
    required(args.participantIdentity, "participant identity");
    required(args.sipTrunkId, "trunk ID");
    phone(args.sipCallTo);
    if (args.sipNumber !== undefined) phone(args.sipNumber);
    const { participantId, participantIdentity, roomName, sipCallId } =
      await liveKitRpc<Infer<typeof callResult>>({
        ...calling,
        method: "CreateSIPParticipant",
        body: {
          ...args,
          ringingTimeout: duration(ringingTimeoutSeconds),
          maxCallDuration: duration(maxCallDurationSeconds),
        },
      });
    return { participantId, participantIdentity, roomName, sipCallId };
  },
});

export const transferSipParticipant = action({
  args: {
    ...participant,
    transferTo: v.string(),
    ringingTimeoutSeconds: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (_ctx, { ringingTimeoutSeconds, ...args }) => {
    required(args.roomName, "room name");
    required(args.participantIdentity, "participant identity");
    if (
      !/^(?:tel:\+?\d+|sips?:[\w+.-]+@[\w.-]+(?::\d{1,5})?)$/i.test(
        args.transferTo,
      )
    ) {
      throw new Error("Expected a tel: or SIP transfer URI");
    }
    await liveKitRpc({
      ...calling,
      method: "TransferSIPParticipant",
      video: { roomAdmin: true, room: args.roomName },
      body: { ...args, ringingTimeout: duration(ringingTimeoutSeconds) },
    });
    return null;
  },
});

const sipCall = { sipCallId: v.string() };
const sensitiveInput = v.object({ sensitiveInputId: v.string() });

function inputSummary({ sensitiveInputId }: Infer<typeof sensitiveInput>) {
  return { sensitiveInputId: required(sensitiveInputId, "sensitive input ID") };
}

export const startSipSensitiveInput = action({
  args: sipCall,
  returns: sensitiveInput,
  handler: async (_ctx, { sipCallId }) => {
    const result = await liveKitRpc<Infer<typeof sensitiveInput>>({
      ...calling,
      method: "StartSIPSensitiveInput",
      body: { sipCallId: required(sipCallId, "call ID") },
    });
    return inputSummary(result);
  },
});

export const stopSipSensitiveInput = action({
  args: { ...sipCall, ...sensitiveInput.fields },
  returns: v.null(),
  handler: async (_ctx, { sipCallId, sensitiveInputId }) => {
    await liveKitRpc({
      ...calling,
      method: "StopSIPSensitiveInput",
      body: {
        sipCallId: required(sipCallId, "call ID"),
        sensitiveInputId: required(sensitiveInputId, "sensitive input ID"),
      },
    });
    return null;
  },
});

export const listSipSensitiveInputs = action({
  args: sipCall,
  returns: v.array(sensitiveInput),
  handler: async (_ctx, { sipCallId }) => {
    const { sensitiveInputs } = await liveKitRpc<{
      sensitiveInputs?: Infer<typeof sensitiveInput>[];
    }>({
      ...calling,
      method: "ListSIPSensitiveInputs",
      body: { sipCallId: required(sipCallId, "call ID") },
      readOnly: true,
    });
    return (sensitiveInputs ?? []).map(inputSummary);
  },
});
