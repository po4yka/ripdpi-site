import { expect, test, type Page } from "@playwright/test";

const APK = /\/releases\/latest\/download\/app-github-release-arm64-v8a\.apk$/;

/** The page without the scene: the line drawings and the headings on screen, and the download in its place. */
async function expectFallback(page: Page) {
  await expect(page.locator(".story-drawing")).toHaveCount(8);
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.locator("h1")).not.toHaveClass(/sr-only/);
  await expect(page.locator("header").getByRole("link", { name: "Download" })).toHaveAttribute("href", APK);
  await expect(page.locator("#rip")).toContainText("Free Android app. Open source.");
}

/** The page runs: the prerendered HTML has no pause button. Before that, the page is the fallback by its nature. */
const hydrated = (page: Page) => expect(page.getByRole("button", { name: "Pause motion" })).toBeVisible();

/** Opens the page with no scene, for tests of the page itself. */
async function openWithoutScene(page: Page, path = "/") {
  await page.route("**/assets/StoryScene-*.js", (route) => route.abort());
  const refused = page.waitForEvent("requestfailed", (r) => r.url().includes("StoryScene"));
  await page.goto(path);
  await refused;
  await hydrated(page);
}

/** The scene has drawn a frame: from then on the heading is for screen readers only. */
const sceneReady = (page: Page) => expect(page.locator("h1")).toHaveClass(/sr-only/, { timeout: 45_000 });

test("a refused WebGL context leaves the line drawings", async ({ page }) => {
  await page.addInitScript(() => {
    // The first context is the page's own probe; the scene asks for the second.
    const original = HTMLCanvasElement.prototype.getContext;
    let asked = 0;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      if (type.includes("webgl") && asked++ > 0) {
        document.documentElement.dataset.refused = "";
        return null;
      }
      return original.call(this, type as "2d", ...(rest as []));
    } as typeof original;
  });
  await page.goto("/");
  await expect(page.locator("html[data-refused]")).toBeAttached({ timeout: 45_000 });
  await expectFallback(page);
});

test("a scene chunk that does not load leaves the line drawings", async ({ page }) => {
  await openWithoutScene(page);
  await expectFallback(page);
});

test("a lost WebGL context brings the line drawings back", async ({ page }) => {
  await page.goto("/");
  await sceneReady(page);
  await page.evaluate(() => document.querySelector("canvas")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext());
  await expectFallback(page);
});

/** Runs `act` in the page on a frame of the opening, while the scene comes in under the drawn mark. */
const inOpening = (page: Page, act: "pause" | "lose") =>
  page.waitForFunction(
    (act) => {
      const layer = document.querySelector("[data-scene]");
      const share = layer ? Number(getComputedStyle(layer).opacity) : 0;
      if (share === 0 || share === 1) return false;
      if (act === "pause") document.querySelector<HTMLElement>("[aria-label='Pause motion']")!.click();
      else document.querySelector("canvas")!.getContext("webgl2")!.getExtension("WEBGL_lose_context")!.loseContext();
      return true;
    },
    act,
    { timeout: 45_000, polling: "raf" },
  );

test("a context lost in the opening brings the whole mark back", async ({ page, request }) => {
  const outlines = (html: string) =>
    [...html.slice(html.indexOf("<svg data-mark")).split("</svg>")[0]!.matchAll(/ (?:d|transform|viewBox)="([^"]+)"/g)].map((m) => m[1]);
  const drawn = outlines(await (await request.get("/")).text());
  expect(drawn).toHaveLength(5);
  await page.goto("/");
  await inOpening(page, "lose");
  await expectFallback(page);
  expect(outlines(await page.locator("[data-mark]").evaluate((el) => el.outerHTML.replace(/^<svg.*? data-mark/, "<svg data-mark")))).toEqual(drawn);
});

test("the pause button holds the opening, and a scroll ends it", async ({ page }) => {
  const errors: Error[] = [];
  page.on("pageerror", (e) => errors.push(e));
  await page.goto("/");
  await inOpening(page, "pause");
  await page.waitForTimeout(2500);
  await expect(page.locator("h1")).not.toHaveClass(/sr-only/);
  await expect(page.locator("[data-mark]")).toBeAttached();
  await page.evaluate(() => window.scrollTo(0, 600));
  await sceneReady(page);
  await expect(page.locator("[data-mark]")).toHaveCount(0);
  await page.setViewportSize({ width: 700, height: 520 });
  await page.waitForTimeout(300);
  expect(errors).toEqual([]);
});

test("a visitor who saves data does not get the scene", async ({ page }) => {
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.addInitScript(() => Object.defineProperty(navigator, "connection", { value: { saveData: true } }));
  await page.goto("/", { waitUntil: "networkidle" });
  await hydrated(page);
  await expectFallback(page);
  expect(requests.filter((url) => url.includes("StoryScene"))).toEqual([]);
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("the words and the download are there", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("h1")).toBeVisible();
    await expect(page.locator("header").getByRole("link", { name: "Download" })).toHaveAttribute("href", APK);
    await expect(page.locator("#rip").getByRole("link", { name: "Download for Android" })).toHaveAttribute("href", APK);
    await page.locator("#rip").getByRole("link", { name: "See how it works" }).click();
    await expect(page).toHaveURL(/#wall$/);
    await expect(page.getByRole("heading", { name: "Every packet, scanned." })).toBeInViewport();
  });
});

test("the pause button holds the scene", async ({ page }) => {
  await page.goto("/");
  await sceneReady(page);
  const holds = async () => {
    const before = await page.locator("canvas").screenshot();
    await page.waitForTimeout(1000);
    return before.equals(await page.locator("canvas").screenshot());
  };
  expect(await holds()).toBe(false);
  await page.getByRole("button", { name: "Pause motion" }).click();
  await expect(page.getByRole("button", { name: "Play motion" })).toBeVisible();
  // The last frame and the fades of the page may still be on their way.
  await expect.poll(holds, { timeout: 30_000 }).toBe(true);
});

test("quick key presses add up, and the address names the chapter", async ({ page }) => {
  await openWithoutScene(page);
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowDown");
  await expect(page.locator("[data-rail]").nth(3)).toHaveAttribute("aria-current", "true");
  await expect(page).toHaveURL(/#trouble$/);
});

test("the page under the story is one more stop for the keys", async ({ page }) => {
  await openWithoutScene(page, "/#get");
  await expect(page.locator("[data-rail]").nth(8)).toHaveAttribute("aria-current", "true");
  const top = () => page.locator("[data-details]").evaluate((el) => Math.abs(el.getBoundingClientRect().top));
  await page.keyboard.press("ArrowDown");
  await expect.poll(top).toBeLessThan(2);
  // From there the keys scroll the plain page, and at its top they lead back to the last chapter.
  await page.keyboard.press("ArrowDown");
  await expect.poll(top).toBeGreaterThan(10);
  await page.keyboard.press("ArrowUp");
  await expect.poll(top).toBeLessThan(2);
  await page.keyboard.press("ArrowUp");
  await expect(page).toHaveURL(/#get$/);
  await expect.poll(top).toBeGreaterThan(400);
  await expect(page.locator("#get").getByRole("link", { name: "Download for Android" })).toBeVisible();
});

test("a shared chapter address opens its chapter", async ({ page }) => {
  await openWithoutScene(page, "/#relay");
  await expect(page.locator("[data-rail]").nth(6)).toHaveAttribute("aria-current", "true");
});

test("the first screen has the download and a way into the story, and takes them with it", async ({ page }) => {
  await openWithoutScene(page);
  const download = page.locator("#rip").getByRole("link", { name: "Download for Android" });
  const more = page.locator("#rip").getByRole("link", { name: "See how it works" });
  await expect(download).toHaveAttribute("href", APK);
  await expect(page.locator("header")).toHaveAttribute("data-quiet", "true");
  await more.click();
  await expect(page.locator("[data-rail]").nth(1)).toHaveAttribute("aria-current", "true");
  await expect(page).toHaveURL(/#wall$/);
  // Links that nobody can see must not take focus.
  await expect(page.locator("#rip [data-interactive]")).toHaveCSS("visibility", "hidden");
  await expect(page.locator("header")).toHaveAttribute("data-quiet", "false");
  await page.keyboard.press("ArrowUp");
  await expect(download).toBeVisible();
});

for (const [width, height] of [[1440, 900], [1280, 640], [844, 390], [667, 375], [390, 844], [320, 568]] as const) {
  test(`the words of the first screen fit at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openWithoutScene(page);
    const box = async (selector: string) => (await page.locator(selector).boundingBox())!;
    const words = await box("[data-opening]");
    const title = await page.locator("h1").evaluate((h1) => {
      const range = document.createRange();
      // The letters, not the block around them, which is as wide as the page.
      range.selectNodeContents(h1.querySelector("[data-title]")!);
      const { right, bottom } = range.getBoundingClientRect();
      return { right, bottom };
    });
    expect(words.x).toBeGreaterThanOrEqual(0);
    expect(words.x + words.width).toBeLessThanOrEqual(width);
    expect(words.y + words.height).toBeLessThanOrEqual(height);
    expect(words.y >= title.bottom || words.x >= title.right).toBe(true);
    // The rail and the pause button stand at the right edge, over the frame.
    const rail = await box("[data-rail-nav]");
    const button = await box("#rip a[href$='.apk']");
    expect(button.x + button.width <= rail.x || button.y >= rail.y + rail.height).toBe(true);
  });
}

test("the header leads past the story", async ({ page }) => {
  await openWithoutScene(page);
  await page.getByRole("link", { name: "Questions" }).click();
  await expect(page.getByRole("heading", { name: "Questions" })).toBeInViewport();
});

test("the Worker answers with Markdown and with a real 404", async ({ request }) => {
  const markdown = await request.get("/", { headers: { Accept: "text/markdown" } });
  expect(markdown.headers()["content-type"]).toContain("text/markdown");
  const missing = await request.get("/no-such-page");
  expect(missing.status()).toBe(404);
  expect(await missing.text()).toContain("Go to RIPDPI");
});
