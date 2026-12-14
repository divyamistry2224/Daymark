import { defineConfig } from "@playwright/test";
// The published-site suite uses the existing deployment, with no preview server.
const live = process.env.DAYMARK_LIVE === "1";
const baseURL = live
  ? "https://daymark.divyamistry2224-642.workers.dev"
  : "http://127.0.0.1:3030";
export default defineConfig({
  testMatch: "**/dashboard.spec.js",
  workers: 1,
  webServer: live
    ? undefined
    : { command: "npm start", url: "http://127.0.0.1:3030" },
  use: {
    baseURL,
    launchOptions: process.env.DAYMARK_CHROMIUM
      ? { executablePath: process.env.DAYMARK_CHROMIUM, chromiumSandbox: true }
      : {},
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 1024 } } },
    { name: "phone", use: { viewport: { width: 390, height: 844 } } },
  ],
});
