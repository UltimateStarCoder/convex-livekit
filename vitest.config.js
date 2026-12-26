import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "edge-runtime",
    env: {
      LIVEKIT_URL: "wss://test.livekit.invalid",
      LIVEKIT_API_KEY: "APITestKey",
      LIVEKIT_API_SECRET: "supersecretkeyfortestingonly_at_least_32b",
      CLERK_JWT_ISSUER_DOMAIN: "https://clerk.invalid",
      LIVEKIT_DEMO_ADMIN: "",
    },
    exclude: ["**/node_modules/**", "**/dist/**", "**/setup.test.ts"],
  },
});
