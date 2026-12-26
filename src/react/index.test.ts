// @vitest-environment node
import {
  makeFunctionReference,
  type PaginationOptions,
  type PaginationResult,
} from "convex/server";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, expectTypeOf, test, vi } from "vitest";
import {
  useLiveKitEvents,
  useLiveKitJoin,
  useLiveKitMediaSessions,
  useLiveKitParticipants,
  useLiveKitRecordings,
  useLiveKitRoom,
  useLiveKitRooms,
} from "./index.js";

const hooks = vi.hoisted(() => ({
  useAction: vi.fn(),
  useQuery: vi.fn(),
  usePaginatedQuery: vi.fn(),
}));
vi.mock("convex/react", () => hooks);

type Page = { paginationOpts: PaginationOptions };
const rooms = makeFunctionReference<
  "query",
  Page,
  PaginationResult<{ name: string }>
>("calls:rooms");
const participants = makeFunctionReference<
  "query",
  Page & { roomName: string },
  PaginationResult<{ sid: string; name?: string }>
>("calls:participants");
const events = makeFunctionReference<
  "query",
  Page & { roomName?: string },
  PaginationResult<{ event: string }>
>("calls:events");
const media = makeFunctionReference<
  "query",
  Page & { projectId: string },
  PaginationResult<{ status: string }>
>("calls:media");

beforeEach(() => {
  vi.clearAllMocks();
});

test("paginated hooks preserve app projections, query scopes and pagination controls", () => {
  const loadMore = vi.fn();
  const controls = { status: "CanLoadMore", isLoading: false, loadMore };
  hooks.usePaginatedQuery
    .mockReturnValueOnce({ ...controls, results: [{ name: "studio" }] })
    .mockReturnValueOnce({ ...controls, results: [{ sid: "PA_1" }] })
    .mockReturnValueOnce({ ...controls, results: [{ event: "room_started" }] })
    .mockReturnValueOnce({
      ...controls,
      results: [{ status: "EGRESS_ACTIVE" }],
    });

  function Dashboard() {
    const roomPage = useLiveKitRooms(rooms, {});
    const people = useLiveKitParticipants(
      participants,
      { roomName: "studio" },
      15,
    );
    const history = useLiveKitEvents(events, { roomName: "studio" }, 10);
    const sessions = useLiveKitMediaSessions(media, { projectId: "p" }, 600);
    expectTypeOf(people.participants).toEqualTypeOf<
      { sid: string; name?: string }[]
    >();
    expectTypeOf(history.events).toEqualTypeOf<{ event: string }[]>();
    expectTypeOf(sessions.mediaSessions).toEqualTypeOf<{ status: string }[]>();
    expect(roomPage.rooms).toBe(roomPage.results);
    expect(people.participants).toEqual([{ sid: "PA_1" }]);
    expect(history.events).toEqual([{ event: "room_started" }]);
    expect(sessions.mediaSessions).toEqual([{ status: "EGRESS_ACTIVE" }]);
    expect(roomPage).toMatchObject(controls);
    return null;
  }
  renderToStaticMarkup(createElement(Dashboard));
  expect(hooks.usePaginatedQuery.mock.calls).toEqual([
    [rooms, {}, { initialNumItems: 25 }],
    [participants, { roomName: "studio" }, { initialNumItems: 15 }],
    [events, { roomName: "studio" }, { initialNumItems: 10 }],
    [media, { projectId: "p" }, { initialNumItems: 500 }],
  ]);
});

test("skip reaches Convex, and invalid page sizes fail before subscribing", () => {
  hooks.usePaginatedQuery.mockReturnValue({ results: [] });
  function List({ size }: { size: number }) {
    useLiveKitParticipants(participants, "skip", size);
    return null;
  }
  renderToStaticMarkup(createElement(List, { size: 10 }));
  expect(hooks.usePaginatedQuery).toHaveBeenCalledWith(participants, "skip", {
    initialNumItems: 10,
  });
  for (const size of [0, -1, 1.5, Infinity]) {
    expect(() => renderToStaticMarkup(createElement(List, { size }))).toThrow(
      /positive integer/,
    );
  }
  expect(hooks.usePaginatedQuery).toHaveBeenCalledOnce();
});

test("recording subscriptions return only the authorized app projection", () => {
  const recordingQuery = makeFunctionReference<
    "query",
    Page & { roomName: string },
    PaginationResult<{ status: string; bytes: number }>
  >("calls:recordings");
  const row = { status: "ready", bytes: 1024 };
  hooks.usePaginatedQuery.mockReturnValueOnce({ results: [row] });
  function List() {
    const { recordings } = useLiveKitRecordings(recordingQuery, {
      roomName: "studio",
    });
    expectTypeOf(recordings).toEqualTypeOf<(typeof row)[]>();
    expect(recordings).toEqual([row]);
    return null;
  }
  renderToStaticMarkup(createElement(List));
  expect(hooks.useAction).not.toHaveBeenCalled();
});

test("room subscriptions stay reactive without minting join tokens on render", () => {
  const getRoom = makeFunctionReference<
    "query",
    { name: string },
    { name: string } | null
  >("calls:room");
  const list = makeFunctionReference<
    "query",
    { roomName: string; limit?: number },
    { sid: string }[]
  >("calls:list");
  const join = makeFunctionReference<
    "action",
    { roomName: string },
    { url: string; token: string; expiresAt: number }
  >("calls:join");
  const start = vi.fn();
  hooks.useAction.mockReturnValue(start);
  hooks.useQuery
    .mockReturnValueOnce({ name: "studio" })
    .mockReturnValueOnce([{ sid: "PA_1" }]);
  function Room() {
    const state = useLiveKitRoom(getRoom, list, "studio", 10);
    const connect = useLiveKitJoin(join);
    expect(state).toEqual({
      room: { name: "studio" },
      participants: [{ sid: "PA_1" }],
    });
    expectTypeOf(connect).parameter(0).toEqualTypeOf<{ roomName: string }>();
    expectTypeOf(connect).returns.resolves.toEqualTypeOf<{
      url: string;
      token: string;
      expiresAt: number;
    }>();
    expect(connect).toBe(start);
    return null;
  }
  renderToStaticMarkup(createElement(Room));
  expect(hooks.useQuery.mock.calls).toEqual([
    [getRoom, { name: "studio" }],
    [list, { roomName: "studio", limit: 10 }],
  ]);
  expect(hooks.useAction).toHaveBeenCalledWith(join);
  expect(start).not.toHaveBeenCalled();
});
