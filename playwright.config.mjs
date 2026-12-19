import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "**/*.spec.mjs",
  fullyParallel: false,
  reporter: "list",
  use: { baseURL: "http://127.0.0.1:4179", browserName: "chromium" },
  webServer: {
    command: "npx vite --host 127.0.0.1 --port 4179 --strictPort",
    url: "http://127.0.0.1:4179/renderer-smoke.html",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
