import { expect, test } from "@playwright/test";

// A software renderer on a sharp screen: the frame rate stays low, so the scene goes down through all its quality levels.
test.use({
  launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  viewport: { width: 480, height: 320 },
  deviceScaleFactor: 2,
});

test("the scene keeps drawing when it steps down in quality", async ({ page }) => {
  const errors: string[] = [];
  page.on("console", (message) => {
    if (/GL_INVALID|INVALID_OPERATION/.test(message.text())) errors.push(message.text());
  });
  await page.goto("/");
  await expect(page.locator("h1.sr-only")).toBeAttached({ timeout: 30_000 });
  // The last level draws at 1.25 pixels for each CSS pixel; the ones above it draw at 1.5.
  await expect.poll(() => page.locator("canvas").evaluate((c: HTMLCanvasElement) => c.width), { timeout: 45_000 }).toBe(480 * 1.25);
  // Buffers that do not match give an error for each frame, and the picture stands still.
  await page.waitForTimeout(1500);
  expect(errors).toEqual([]);
});
