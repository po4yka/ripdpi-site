import { expect, test, type Page } from "@playwright/test";

test.use({ viewport: { width: 480, height: 320 } });

/** The programs that the scene has linked so far. */
const linked = (page: Page) => page.evaluate(() => (window as unknown as { links: number }).links);

test.beforeEach(async ({ page }) => {
  // Only a limit for a slow runner.
  test.setTimeout(150_000);
  // A program is linked before the draw that needs it, so the draws themselves can go: without them a software renderer
  // runs the whole story in seconds.
  await page.addInitScript(() => {
    const count = Object.assign(window, { links: 0 });
    const gl = WebGL2RenderingContext.prototype;
    gl.drawArrays = gl.drawArraysInstanced = gl.drawElements = gl.drawElementsInstanced = () => {};
    const { linkProgram } = gl;
    gl.linkProgram = function (program) {
      // The passes of the lens have a name, and the things of the scene have none. A slow runner can step down in
      // quality on the way, and that makes a new lens.
      const sources = this.getAttachedShaders(program)?.map((shader) => this.getShaderSource(shader) ?? "") ?? [];
      if (!sources.some((source) => /^#define SHADER_NAME \w/m.test(source))) count.links++;
      linkProgram.call(this, program);
    };
  });
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`the first scroll through the story links no new programs (motion: ${reducedMotion})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await page.goto("/");
    await expect(page.locator("h1.sr-only")).toBeAttached({ timeout: 60_000 });
    // The warm-up is over when no program has come for two seconds.
    let last = -1;
    await expect
      .poll(async () => last === (last = await linked(page)), { intervals: [2000], timeout: 60_000 })
      .toBe(true);
    expect(last).toBeGreaterThan(20);

    // A steady scroll, slow enough that the camera takes the ride through the tunnel.
    await page.evaluate(
      () =>
        new Promise<void>((done) => {
          const end = document.documentElement.scrollHeight - innerHeight;
          const start = performance.now();
          const step = () => {
            const share = Math.min(1, (performance.now() - start) / 12_000);
            scrollTo({ top: share * end, behavior: "instant" });
            if (share < 1) requestAnimationFrame(step);
            else setTimeout(done, 1500);
          };
          step();
        }),
    );
    // A little room for a program that only one renderer needs.
    expect((await linked(page)) - last).toBeLessThanOrEqual(2);
  });
}
