/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import schema from "./schema.js";

const modules = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"]);
export { env as testEnv } from "./_generated/server.js";

export function initConvexTest() {
  return convexTest({ schema, modules, transactionLimits: true });
}
