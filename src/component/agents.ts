import { type Infer, v } from "convex/values";
import { action } from "./_generated/server.js";
import { agentDispatchValidator, liveKitRpc } from "./lk.js";
import { sanitizeAttributes } from "./sanitize.js";

const enumValue = v.union(v.string(), v.number());
const dispatch = v.object({
  ...agentDispatchValidator.fields,
  id: v.string(),
  room: v.string(),
  restartPolicy: v.optional(enumValue),
  state: v.optional(
    v.object({
      createdAt: v.optional(v.string()),
      deletedAt: v.optional(v.string()),
      trigger: v.optional(enumValue),
      jobs: v.array(
        v.object({
          id: v.string(),
          type: v.optional(enumValue),
          state: v.optional(
            v.object({
              status: v.optional(enumValue),
              reason: v.optional(enumValue),
              participantIdentity: v.optional(v.string()),
              attempts: v.optional(v.number()),
            }),
          ),
        }),
      ),
    }),
  ),
});

type Dispatch = Infer<typeof dispatch>;
const dispatchKey = { roomName: v.string(), dispatchId: v.string() };

// Jobs can embed room credentials and private worker errors. Expose only progress.
function snapshot(value: Dispatch): Dispatch {
  if (!value?.id || !value.room) {
    throw new Error("Invalid LiveKit agent dispatch");
  }
  const {
    id,
    room,
    agentName,
    metadata,
    attributes,
    deployment,
    restartPolicy,
    threadId,
    state,
  } = value;
  return {
    id,
    room,
    // Automatic dispatches can target an unnamed worker.
    agentName: agentName ?? "",
    metadata,
    attributes: sanitizeAttributes(attributes),
    deployment,
    restartPolicy,
    threadId,
    state: state
      ? {
          createdAt: state.createdAt,
          deletedAt: state.deletedAt,
          trigger: state.trigger,
          jobs: (state.jobs ?? []).map(({ id, type, state }) => ({
            id,
            type,
            state: state
              ? {
                  status: state.status,
                  reason: state.reason,
                  participantIdentity: state.participantIdentity,
                  attempts: state.attempts,
                }
              : undefined,
          })),
        }
      : undefined,
  };
}

export const createDispatch = action({
  args: { roomName: v.string(), ...agentDispatchValidator.fields },
  returns: dispatch,
  handler: async (_ctx, { roomName, ...args }) => {
    if (!args.agentName.trim()) throw new Error("An agent name is required");
    return snapshot(
      await liveKitRpc<Dispatch>({
        service: "AgentDispatchService",
        method: "CreateDispatch",
        body: { room: roomName, ...args },
        video: { roomAdmin: true, room: roomName },
      }),
    );
  },
});

async function readDispatches(room: string, dispatchId?: string) {
  const result = await liveKitRpc<{ agentDispatches?: Dispatch[] }>({
    service: "AgentDispatchService",
    method: "ListDispatch",
    body: { room, dispatchId },
    video: { roomAdmin: true, room },
    readOnly: true,
  });
  return (result.agentDispatches ?? []).map(snapshot);
}

export const listDispatch = action({
  args: { roomName: v.string() },
  returns: v.array(dispatch),
  handler: (_ctx, { roomName }) => readDispatches(roomName),
});

export const getDispatch = action({
  args: dispatchKey,
  returns: v.union(dispatch, v.null()),
  handler: async (_ctx, { roomName, dispatchId }) => {
    if (!dispatchId.trim()) throw new Error("A dispatch ID is required");
    const results = await readDispatches(roomName, dispatchId);
    return results.find(({ id }) => id === dispatchId) ?? null;
  },
});

export const deleteDispatch = action({
  args: dispatchKey,
  returns: v.null(),
  handler: async (_ctx, { roomName, dispatchId }) => {
    if (!dispatchId.trim()) throw new Error("A dispatch ID is required");
    await liveKitRpc({
      service: "AgentDispatchService",
      method: "DeleteDispatch",
      body: { room: roomName, dispatchId },
      video: { roomAdmin: true, room: roomName },
    });
    return null;
  },
});
