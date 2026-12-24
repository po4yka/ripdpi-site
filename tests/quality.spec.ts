import { expect, test } from "@playwright/test";

// The canvas is this wide on the page. A sharp screen, so that the quality level alone sets the pixels of the canvas.
const WIDTH = 480;
test.use({ viewport: { width: WIDTH, height: 320 }, deviceScaleFactor: 2 });

test("the scene keeps its buffers in order when it steps down in quality", async ({ page }) => {
  // Only limits for a slow runner: with a software renderer the test takes some 15 seconds.
  test.setTimeout(150_000);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (/GL_INVALID|INVALID_OPERATION/.test(message.text())) errors.push(message.text());
  });
  // The scene steps down when it is slow for some 20 frames. How long that takes must not depend on the machine: on a
  // software renderer it can be a minute. So the frames draw nothing, and the page's clock says that each one was slow.
  // The buffers are still made, resized and copied, and that is where a step down can go wrong.
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype;
    gl.drawArrays = gl.drawArraysInstanced = gl.drawElements = gl.drawElementsInstanced = () => {};
    const now = performance.now.bind(performance);
    let lost = 0;
    const frame = () => {
      lost += 300;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    performance.now = () => now() + lost;
  });
  await page.goto("/");
  await expect(page.locator("h1.sr-only")).toBeAttached({ timeout: 60_000 });
  // The last level draws at 1.25 pixels for each CSS pixel; the ones above it draw at 1.5.
  await expect.poll(() => page.locator("canvas").evaluate((c: HTMLCanvasElement) => c.width), { timeout: 60_000 }).toBe(WIDTH * 1.25);
  // Buffers that do not match give an error for each frame, and the picture stands still.
  await page.waitForTimeout(1000);
  expect(errors).toEqual([]);
});
