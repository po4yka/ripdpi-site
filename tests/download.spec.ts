import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";
import jsQR from "jsqr";

import type { Release } from "../app/story/release-data";
import { readRelease } from "../scripts/release";

// What the build under test knows: null when it could not reach GitHub, and then the page must have no plate.
const release = JSON.parse(readFileSync("app/generated/release.json", "utf8")) as Release | null;
const LATEST = "https://github.com/po4yka/RIPDPI/releases/latest/download/app-github-release-arm64-v8a.apk";
const PHONE_URL = "https://ripdpi.dev/#get";

const details = (page: Page) => page.getByRole("region", { name: "Get RIPDPI" });

async function open(page: Page) {
  await page.route("**/assets/StoryScene-*.js", (route) => route.abort());
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Pause motion" })).toBeVisible();
}

/** Reads the QR code from the pixels of a screenshot, as a phone does. */
async function scan(page: Page, png: Buffer) {
  const image = await page.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const canvas = new OffscreenCanvas(img.width, img.height);
    const context = canvas.getContext("2d")!;
    context.drawImage(img, 0, 0);
    return { width: img.width, height: img.height, data: Array.from(context.getImageData(0, 0, img.width, img.height).data) };
  }, `data:image/png;base64,${png.toString("base64")}`);
  return jsQR(Uint8ClampedArray.from(image.data), image.width, image.height)?.data;
}

test.describe("the release script", () => {
  const sha = "a".repeat(64);
  const apk = "app-github-release-arm64-v8a.apk";
  const base = "https://github.com/po4yka/RIPDPI/releases/download/v9.9.9";
  const github = ({ digest = sha, sums = `${sha}  ${apk}\n`, license = "BSD 3-Clause License\n", url = `${base}/${apk}`, status = 200 } = {}) =>
    (async (input: string) => {
      if (input.endsWith("SHA256SUMS")) return new Response(sums);
      if (input.endsWith("LICENSE")) return new Response(license);
      const asset = { name: apk, size: 5, digest: `sha256:${digest}`, browser_download_url: url };
      return Response.json({ tag_name: "v9.9.9", published_at: "2026-01-02T03:04:05Z", assets: [asset] }, { status });
    }) as unknown as typeof fetch;

  test("gives the facts of the tagged file", async () => {
    expect(await readRelease(github())).toEqual({
      tag: "v9.9.9",
      published: "2026-01-02T03:04:05Z",
      apkUrl: `${base}/${apk}`,
      size: 5,
      sha256: sha,
      license: "BSD-3-Clause",
    });
  });

  test("names only a licence that it knows", async () => {
    const agpl = "        GNU AFFERO GENERAL PUBLIC LICENSE\n           Version 3, 19 November 2007\n";
    expect((await readRelease(github({ license: agpl }))).license).toBe("AGPL-3.0");
    expect((await readRelease(github({ license: "Something else" }))).license).toBeNull();
  });

  test("refuses facts that it cannot verify", async () => {
    await expect(readRelease(github({ status: 403 }))).rejects.toThrow("403");
    await expect(readRelease(github({ digest: "b".repeat(64) }))).rejects.toThrow("do not agree");
    await expect(readRelease(github({ sums: `${sha}  other.apk\n` }))).rejects.toThrow("do not agree");
    await expect(readRelease(github({ url: LATEST }))).rejects.toThrow("no usable");
    await expect(readRelease((() => Promise.reject(new Error("offline"))) as typeof fetch)).rejects.toThrow("offline");
  });
});

test("the plate describes the file that its own button downloads", async ({ page }) => {
  await open(page);
  // By text, not by role: the button of the story is hidden until its chapter.
  const buttons = page.locator("a", { hasText: "Download for Android" });
  await expect(buttons).toHaveCount(3);
  // The first screen names no release, so its button gives the newest one.
  await expect(buttons.first()).toHaveAttribute("href", LATEST);
  if (!release) {
    for (const button of await buttons.all()) await expect(button).toHaveAttribute("href", LATEST);
    await expect(page.locator("[data-hash]")).toHaveCount(0);
    return;
  }
  expect(release.apkUrl).toContain(`/releases/download/${release.tag}/`);
  for (const button of (await buttons.all()).slice(1)) await expect(button).toHaveAttribute("href", release.apkUrl);
  const plate = details(page).locator("[data-trust-plate]");
  await expect(plate).toContainText(release.tag);
  await expect(plate).toContainText(`${release.sha256.slice(0, 8)}…${release.sha256.slice(-8)}`);
  await expect(plate.getByRole("link", { name: "SHA256SUMS" })).toHaveAttribute("href", `https://github.com/po4yka/RIPDPI/releases/download/${release.tag}/SHA256SUMS`);
  await expect(plate.getByRole("link", { name: `Source at ${release.tag}` })).toHaveAttribute("href", new RegExp(`/tree/${release.tag}$`));
});

test("the page names only the licence of the file that it links to", async ({ page }) => {
  await open(page);
  const footer = page.locator("footer");
  const data = JSON.parse((await page.locator('script[type="application/ld+json"]').first().textContent())!);
  const app = data["@graph"][0];
  expect(app.downloadUrl).toBe(release?.apkUrl ?? LATEST);
  if (release) {
    expect(app.license).toBe(`https://github.com/po4yka/RIPDPI/blob/${release.tag}/LICENSE`);
    if (release.license) await expect(footer).toContainText(`${release.tag} under ${release.license}`);
  } else {
    expect(app.license).toBeUndefined();
    await expect(footer).not.toContainText(/AGPL|BSD/);
  }
});

test.describe("the copy button", () => {
  test.skip(!release, "This build has no release facts");

  test("copies the full hash from the keyboard and says so", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page);
    const plate = details(page).locator("[data-trust-plate]");
    await details(page).getByRole("link", { name: "Download for Android" }).focus();
    await page.keyboard.press("Tab");
    const copy = plate.getByRole("button", { name: "Copy the full SHA-256" });
    await expect(copy).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(plate.getByRole("status")).toHaveText("Full SHA-256 copied");
    await expect(copy).toBeFocused();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(release!.sha256);
  });

  test("shows the full hash when the clipboard refuses", async ({ page }) => {
    await page.addInitScript(() => {
      navigator.clipboard.writeText = () => Promise.reject(new Error("refused"));
    });
    await open(page);
    const plate = details(page).locator("[data-trust-plate]");
    await plate.getByRole("button", { name: "Copy the full SHA-256" }).click();
    await expect(plate.locator("[data-hash]")).toHaveText(release!.sha256);
    await expect(plate.getByRole("status")).toContainText("Could not copy");
  });
});

test.describe("without JavaScript", () => {
  test.use({ javaScriptEnabled: false });
  test("the plate shows the full hash and no copy button", async ({ page }) => {
    test.skip(!release, "This build has no release facts");
    await page.goto("/");
    await expect(details(page).locator("[data-hash]")).toHaveText(release!.sha256);
    await expect(page.getByRole("button", { name: "Copy the full SHA-256" })).toHaveCount(0);
  });
});

test.describe("on a computer", () => {
  test.use({ viewport: { width: 1280, height: 640 } });
  test("a program reads the QR code from the screen", async ({ page }) => {
    await open(page);
    const code = details(page).getByRole("img", { name: "QR code for ripdpi.dev/#get" });
    await code.scrollIntoViewIfNeeded();
    expect(await scan(page, await page.screenshot())).toBe(PHONE_URL);
    await page.goto("/#get");
    const inStory = page.locator("#get [data-phone-code]");
    await expect(inStory).toBeVisible();
    // The words of the chapter fade in.
    await expect(async () => expect(await scan(page, await page.screenshot())).toBe(PHONE_URL)).toPass({ timeout: 10_000 });
  });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("there is no QR code, and the download stays", async ({ page }) => {
    await open(page);
    await expect(page.locator("[data-phone-code]")).toHaveCount(2);
    for (const code of await page.locator("[data-phone-code]").all()) await expect(code).toBeHidden();
    await expect(details(page).getByRole("link", { name: "Download for Android" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});
