/// <reference types="vite/client" />
import type { TestConvex } from "convex-test";
import workpool from "@convex-dev/workpool/test";
import type { GenericSchema, SchemaDefinition } from "convex/server";
import type { ComponentApi } from "./component/_generated/component.js";
import schema from "./component/schema.js";

const modules = import.meta.glob([
  "./component/**/*.ts",
  "!./component/**/*.test.ts",
]);

/** Register an isolated instance with convex-test or defineTestApp. */
export function register<
  Schema extends SchemaDefinition<GenericSchema, boolean>,
>(t: TestConvex<Schema>, name = "convexLivekit"): ComponentApi {
  workpool.register(t, name + "/roomRefresh");
  return t.registerComponent<ComponentApi>(name, schema, modules);
}

export default { register, schema, modules };
