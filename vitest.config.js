import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "edge-runtime",
    env: {
      LIVEKIT_URL: "wss://test.livekit.invalid",
      LIVEKIT_API_KEY: "APITestKey",
      LIVEKIT_API_SECRET: "supersecretkeyfortestingonly_at_least_32b",
      LIVEKIT_DEMO_KEY: "demo-member-for-tests",
      LIVEKIT_DEMO_ADMIN_KEY: "demo-admin-for-tests",
    },
    exclude: ["**/node_modules/**", "**/dist/**", "**/setup.test.ts"],
  },
});
