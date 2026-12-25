import { defineConfig } from "@playwright/test";

const PORT = 8788;

// The tests run against the production build in the real Worker, so run `npm run build` first.
export default defineConfig({
  testDir: "tests",
  timeout: 60_000,
  // A software renderer takes every core for one scene. With two at a time, a scene can open too late for its limit.
  workers: 1,
  forbidOnly: !!process.env.CI,
  use: {
    baseURL: `http://localhost:${PORT}`,
    // The installed Chrome, so there is no browser to download. SwiftShader draws WebGL where there is no GPU.
    channel: "chrome",
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
    // Small, because a software renderer pays for each pixel.
    viewport: { width: 800, height: 520 },
  },
  webServer: {
    command: `npx wrangler dev --port ${PORT}`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
