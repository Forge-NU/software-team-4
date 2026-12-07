import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 1, // The terminal/map integration deliberately shares one campus session.
  use: { baseURL: "http://localhost:8081" },
  webServer: [
    {
      command: "node scripts/start-map-test-api.mjs",
      url: "http://127.0.0.1:8000/health",
      reuseExistingServer: true,
      timeout: 30_000,
    },
    {
      command: "npx expo start --web --port 8081",
      url: "http://localhost:8081",
      reuseExistingServer: true,
      timeout: 180_000,
    },
  ],
});
