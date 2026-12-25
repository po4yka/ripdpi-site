import { defineConfig } from "@playwright/test";

const PORT = 8788;

// The tests run against the production build in the real Worker, so run `npm run build` first.
export default defineConfig({
  testDir: "tests",
  timeout: 60_000,
  workers: 2,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: `http://localhost:${PORT}`,
    // The installed Chrome, so there is no browser to download. SwiftShader draws WebGL where there is no GPU.
    channel: "chrome",
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
    // Small, because a software renderer pays for each pixel.
    viewport: { width: 800, height: 520 },
  },
  // The shader test keeps a software renderer busy for a minute or more. Beside it the scene of another test opens too
  // late for its limit, so it runs last, alone.
  projects: [
    { name: "site", testIgnore: /warmup/ },
    { name: "shaders", testMatch: /warmup/, dependencies: ["site"] },
  ],
  webServer: {
    command: `npx wrangler dev --port ${PORT}`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
