import { expect, test } from "@playwright/test";

declare global {
  interface Window {
    framesWithoutCopy: number;
    framesOfLastStep: number;
  }
}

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
  await page.addInitScript((lastWidth) => {
    const gl = WebGL2RenderingContext.prototype;
    gl.drawArrays = gl.drawArraysInstanced = gl.drawElements = gl.drawElementsInstanced = () => {};
    const now = performance.now.bind(performance);
    let lost = 0;
    // A buffer with samples is copied out in each frame, so the copies stop when the scene has dropped its samples.
    const blit = gl.blitFramebuffer;
    let copied = false;
    window.framesWithoutCopy = 0;
    window.framesOfLastStep = 0;
    gl.blitFramebuffer = function (...args) {
      copied = true;
      blit.apply(this, args);
    };
    const frame = () => {
      lost += 300;
      window.framesWithoutCopy = copied ? 0 : window.framesWithoutCopy + 1;
      if (copied && document.querySelector("canvas")?.width === lastWidth) window.framesOfLastStep++;
      copied = false;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    performance.now = () => now() + lost;
  }, WIDTH * 1.25);
  await page.goto("/");
  await expect(page.locator("h1.sr-only")).toBeAttached({ timeout: 60_000 });
  // The last level draws at 1.25 pixels for each CSS pixel; the ones above it draw at 1.3.
  await expect.poll(() => page.locator("canvas").evaluate((c: HTMLCanvasElement) => c.width), { timeout: 60_000 }).toBe(WIDTH * 1.25);
  // The samples go last, some frames after the size: the scene first gets its materials ready.
  await expect.poll(() => page.evaluate(() => window.framesWithoutCopy), { timeout: 60_000 }).toBeGreaterThan(5);
  // A slow scene must not wait long for that: at one material in every third frame it took more than a hundred frames.
  expect(await page.evaluate(() => window.framesOfLastStep)).toBeLessThan(40);
  // Buffers that do not match give an error for each frame, and the picture stands still.
  await page.waitForTimeout(1000);
  expect(errors).toEqual([]);
});
