import { expect, test } from "@playwright/test";
import * as THREE from "three";

import { ems, FIRST_PUSHES, layoutCaption, LETTER_SPACING, LINE_HEIGHT, PUSHES } from "../app/scene/captionLayout";
import { MOON_EDGE } from "../app/scene/Scenery";
import { backOff, type Shot, shotAt } from "../app/scene/shots";
import { CHAPTERS } from "../app/story/chapters";

interface Point {
  x: number;
  y: number;
}

const FOV = 42;
/** The width and the height of the screen, and the left edge of the page's words on it. */
const SCREENS = [
  [1440, 900, 192],
  [1366, 768, 155],
  [1280, 640, 112],
  [1920, 1080, 432],
  [2560, 1080, 752],
  [844, 390, 28],
  [390, 844, 20],
  [320, 568, 20],
] as const;

/** The camera of the `Director` in StoryScene at rest, written out again so an error in the layout's own shows. */
function director(shot: Shot, aspect: number, push: number): THREE.PerspectiveCamera {
  const far = backOff(aspect);
  const camera = new THREE.PerspectiveCamera(FOV, aspect);
  if (shot.lookZ === undefined) {
    camera.position.set(shot.x, shot.y + (far - 1) * 1.6, shot.z * push * far);
    camera.lookAt(shot.lookX, shot.lookY + (far - 1) * 0.8, 0);
  } else {
    // The last shot looks along the route, and goes on by up to 1.2.
    camera.position.set(shot.x, shot.y, shot.z);
    camera.lookAt(shot.lookX, shot.lookY, shot.lookZ);
    camera.position.x -= 12 * (1 - push);
  }
  camera.updateMatrixWorld();
  return camera;
}

/** A point of a caption's block, from the middle of its left edge, in the world. */
function onBlock({ x, y, z, turn }: { x: number; y: number; z: number; turn?: THREE.Quaternion }, right: number, up: number): [number, number, number] {
  const p = new THREE.Vector3(right, up, 0);
  if (turn) p.applyQuaternion(turn);
  return p.add(new THREE.Vector3(x, y, z)).toArray();
}

/** The layout of chapter `i` with the inputs that `Captions` gives it. */
function layoutOf(i: number, width: number, height: number, left: number) {
  const aspect = width / height;
  const pushes = i ? PUSHES : FIRST_PUSHES;
  const moon = aspect > 1 ? MOON_EDGE : undefined;
  const shot = shotAt(i, aspect, height);
  return { shot, pushes, moon, ...layoutCaption(CHAPTERS[i]!.caption, shot, { width, height, fov: FOV, left, moon }, pushes) };
}

for (const [width, height, left] of SCREENS) {
  test(`every caption is inside the frame and clear of the props at ${width}x${height}`, () => {
    const aspect = width / height;
    CHAPTERS.forEach((chapter, i) => {
      const { shot, pushes, moon, text, fontSize, ...place } = layoutOf(i, width, height, left);
      const lines = text.split("\n");
      const half = (lines.length * LINE_HEIGHT * fontSize) / 2;
      const wide = Math.max(...lines.map(ems)) * fontSize;
      expect(text.replaceAll("\n", " ")).toBe(chapter.caption);
      expect(fontSize, chapter.id).toBeGreaterThan(0);
      for (const push of [pushes[0]!, (pushes[0]! + pushes[1]!) / 2, pushes[1]!]) {
        const camera = director(shot, aspect, push);
        const onScreen = (px: number, py: number, pz: number) => {
          const p = new THREE.Vector3(px, py, pz).project(camera);
          return { x: ((p.x + 1) / 2) * width, y: ((1 - p.y) / 2) * height };
        };
        const corners = [0, wide].flatMap((px) => [-half, half].map((py) => onScreen(...onBlock(place, px, py))));
        for (const corner of corners) {
          expect(corner.x, chapter.id).toBeGreaterThanOrEqual(left - 1);
          expect(corner.x, chapter.id).toBeLessThanOrEqual(width - 16);
          // Under the header, which is 80 px high.
          expect(corner.y, chapter.id).toBeGreaterThanOrEqual(80);
          expect(corner.y, chapter.id).toBeLessThanOrEqual(height * 0.6);
        }
        if (moon && !place.turn) {
          // Where the line of sight to the moon's edge meets the plane of the caption.
          const edge = camera.position.x + (moon.x * (camera.position.z - place.z)) / -moon.z;
          expect(place.x + wide, `${chapter.id} runs into the moon`).toBeLessThanOrEqual(edge + 0.01);
        }
        // Clear of the props in at least one of the ways that the shot names.
        const clear = (shot.clear ?? [{}]).some(({ leftOf, above }) => {
          // The edges lean on screen, because the camera turns and looks up: take each at the place of the corner.
          const stop = ({ y: at }: Point) => {
            if (!leftOf) return Infinity;
            const [a, b] = [onScreen(leftOf[0], 2, leftOf[1]), onScreen(leftOf[0], 8, leftOf[1])];
            return a.x + ((b.x - a.x) * (at - a.y)) / (b.y - a.y);
          };
          const roof = ({ x: at }: Point) => {
            if (!above) return Infinity;
            const [a, b] = [onScreen(shot.lookX - 5, ...above), onScreen(shot.lookX + 5, ...above)];
            return a.y + ((b.y - a.y) * (at - a.x)) / (b.x - a.x);
          };
          return corners.every((corner) => corner.x <= stop(corner) + 1 && corner.y <= roof(corner) + 1);
        });
        expect(clear, `${chapter.id} runs into a prop`).toBe(true);
      }
    });
  });
}

test("a caption stays readable and in the frame on a page zoomed so far in that the props leave it no room", () => {
  for (const [width, height, left] of [
    [455, 217, 20],
    [568, 320, 20],
    [320, 256, 20],
  ] as const) {
    CHAPTERS.forEach((chapter, i) => {
      const { shot, pushes, text, fontSize, ...place } = layoutOf(i, width, height, left);
      const lines = text.split("\n");
      const half = (lines.length * LINE_HEIGHT * fontSize) / 2;
      const wide = Math.max(...lines.map(ems)) * fontSize;
      for (const push of pushes) {
        const camera = director(shot, width / height, push);
        const project = (px: number, py: number) => new THREE.Vector3(...onBlock(place, px, py)).project(camera);
        const pixels = ((project(0, 0).y - project(0, -fontSize).y) / 2) * height;
        expect(pixels, `${chapter.id} at ${width}x${height}`).toBeGreaterThanOrEqual(14);
        for (const p of [project(0, half), project(wide, half), project(0, -half), project(wide, -half)]) {
          expect(Math.abs(p.x), chapter.id).toBeLessThanOrEqual(1);
          expect(p.y, chapter.id).toBeGreaterThanOrEqual(-1);
          expect(((1 - p.y) / 2) * height, chapter.id).toBeGreaterThanOrEqual(80);
        }
      }
    });
  }
});

test("no line is wider in the caption's font than the layout takes it to be", async ({ page }) => {
  await page.route("**/assets/StoryScene-*.js", (route) => route.abort());
  await page.goto("/");
  const letters = Array.from({ length: 94 }, (_, i) => String.fromCharCode(33 + i));
  const words = [...CHAPTERS.map((chapter) => chapter.caption), ...letters, "’", "–", "—"];
  const widths = await page.evaluate(async (lines) => {
    const face = new FontFace("Caption", "url(/fonts/geist_sans_bold.ttf)");
    document.fonts.add(await face.load());
    const context = document.createElement("canvas").getContext("2d")!;
    context.font = "100px Caption";
    return lines.map((line) => context.measureText(line).width / 100);
  }, words);
  words.forEach((word, i) => expect(widths[i]! + word.length * LETTER_SPACING, word).toBeLessThanOrEqual(ems(word) + 0.01));
});

test("the page's words change with the scene, and with the scroll once the scene is off screen", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await expect(page.locator("h1")).toHaveClass(/sr-only/, { timeout: 60_000 });
  /** Scrolls at once to a story position, and gives what the page shows after the scroll and before the scene has caught up. */
  const jump = (c: number) =>
    page.evaluate(async (at) => {
      const root = document.querySelector<HTMLElement>("[data-chapter]")!.parentElement!.parentElement!;
      const scrolled = new Promise((done) => addEventListener("scroll", done, { once: true }));
      scrollTo({ top: ((root.offsetHeight - innerHeight) * at) / 9, behavior: "instant" });
      await scrolled;
      // The page hears of the scroll in the next frame. Two frames are too few for the scene to get to the next words.
      for (let i = 0; i < 2; i++) await new Promise((done) => requestAnimationFrame(done));
      return {
        current: [...document.querySelectorAll("[data-rail]")].findIndex((a) => a.getAttribute("aria-current") === "true"),
        old: Number(document.querySelector<HTMLElement>("#wall [data-fade]:last-child")!.style.opacity),
      };
    }, c);
  const wall = page.locator("#wall [data-fade]").last();
  await jump(1.3);
  await expect(wall).toHaveCSS("opacity", "1", { timeout: 30_000 });
  // The rail follows the reader at once; the words wait for the scene.
  expect(await jump(2.3)).toEqual({ current: 2, old: 1 });
  await expect(wall).toHaveCSS("opacity", "0", { timeout: 30_000 });
  await expect(page.locator("#checkpoint [data-fade]").last()).toHaveCSS("opacity", "1", { timeout: 30_000 });
  // Under the story the scene draws nothing, and the words are those of the end of the story.
  await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await expect(page.locator("#get [data-interactive]")).toHaveCSS("visibility", "visible");
  await expect(wall).toHaveCSS("opacity", "0");
  // A paused scene still brings the words along.
  await jump(1.3);
  await expect(wall).toHaveCSS("opacity", "1", { timeout: 30_000 });
  await page.getByRole("button", { name: "Pause motion" }).click();
  await jump(2.3);
  await expect(wall).toHaveCSS("opacity", "0", { timeout: 30_000 });
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });
  for (const id of ["features", "questions"]) {
    test(`a link to #${id} leaves its heading under the header, not behind it`, async ({ page }) => {
      await page.route("**/assets/StoryScene-*.js", (route) => route.abort());
      await page.goto(`/#${id}`);
      const heading = page.locator(`#${id} h2`);
      await expect(heading).toBeInViewport();
      const foot = () => page.locator("[data-header]").evaluate((el) => el.getBoundingClientRect().bottom);
      await expect.poll(async () => (await heading.boundingBox())!.y - (await foot())).toBeGreaterThanOrEqual(0);
    });
  }
});
