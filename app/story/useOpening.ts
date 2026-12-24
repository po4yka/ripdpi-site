import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { useEffect, useRef, type RefObject } from "react";

import { firstOutlines, type Outline, type Point } from "~/scene/outline";
import { DARK, LIT, opening, titleMatrix, titleTransform, type TitlePlace } from "./opening";
import { chapterPosition, story } from "./progress";

/** The box of the mark in its own units (`Mark.tsx`): the middle, the top and the foot of its stone. */
const MARK = { x: 512.4, top: 175, foot: 838.4 };
/** The width of the drawn line, in CSS pixels. */
const LINE = 2.5;
/** The longest that a ready scene waits for the lines, in seconds. */
const HURRY = 0.2;
/** Past this story position the reader is on the way, and the opening does not play. */
const LEFT = 0.01;

/** The corners of the mark's outlines, in its own units and in the order of `firstOutlines`: the stone, the ghost, the eyes. */
const CORNERS: Point[][] = [
  [[238, 838], [238, 755], [282, 755], [512, 175], [742, 755], [787, 755], [787, 838]],
  [[513, 448], [659, 672], [365, 660]],
  [[588, 353], [590, 443]],
  [[435, 353], [434, 443]],
];
/** The points on the way from one corner to the next. */
const STEPS = 48;

const pathOf = (points: readonly Point[]) => `M${points.map((p) => p.map((v) => v.toFixed(2)).join(" ")).join("L")}Z`;

/** Walks an outline from corner to corner in equal steps, so the same step of two outlines is the same place on both. */
function walk({ points, corners }: Outline): Point[] {
  const at = corners.map(([x, y]) => {
    const far = points.map(([px, py]) => Math.hypot(px - x, py - y));
    return far.indexOf(Math.min(...far));
  });
  return at.flatMap((from, k) => {
    const count = (at[(k + 1) % at.length]! - from + points.length) % points.length;
    const leg = Array.from({ length: count + 1 }, (_, i) => points[(from + i) % points.length]!);
    const run = [0];
    for (let i = 1; i <= count; i++) run.push(run[i - 1]! + Math.hypot(leg[i]![0] - leg[i - 1]![0], leg[i]![1] - leg[i - 1]![1]));
    let i = 0;
    return Array.from({ length: STEPS }, (_, step): Point => {
      const want = (run[count]! * step) / STEPS;
      while (i < count - 1 && run[i + 1]! < want) i++;
      const [p, q] = [leg[i]!, leg[i + 1]!];
      const t = (want - run[i]!) / (run[i + 1]! - run[i]! || 1);
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    });
  });
}

/** The outlines of the drawn mark, from its paths: the first path holds the stone and the ghost cut out of it. */
function markOutlines(drawn: string[]): Point[][] {
  const [stone, ghost, ...eyes] = drawn.flatMap((d) => d.split(/(?<=Z)(?=M)/));
  return [stone!, ghost!, ...eyes].map((d, i) => {
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", d);
    const length = path.getTotalLength();
    const points = Array.from({ length: 400 }, (_, k): Point => {
      const p = path.getPointAtLength((length * k) / 400);
      return [p.x, p.y];
    });
    // The hole for the ghost runs the other way round.
    return walk({ points: i === 1 ? points.reverse() : points, corners: CORNERS[i]! });
  });
}

/** Puts the mark where the scene will show the stone. Gives the outlines of the stone, the ghost and its eyes in the mark's own units. */
function placeMark(svg: SVGSVGElement): Point[][] {
  const { clientWidth: width, clientHeight: height } = svg.closest<HTMLElement>("[data-frame]")!;
  const { outlines, box } = firstOutlines(width, height);
  const scale = (box.foot - box.top) / (MARK.foot - MARK.top);
  const [x, y] = [box.x - MARK.x * scale, box.top - MARK.top * scale];
  svg.dataset.placed = "";
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.querySelector("g")!.setAttribute("transform", `translate(${x} ${y}) scale(${scale})`);
  svg.querySelectorAll("path").forEach((p) => (p.style.strokeWidth = String(LINE / scale)));
  const own = ([px, py]: Point): Point => [(px - x) / scale, (py - y) / scale];
  return outlines.map(({ points, corners }) => walk({ points: points.map(own), corners: corners.map(own) }));
}

/** Draws outlines on the paths of the mark. */
function drawOutlines(paths: NodeListOf<SVGPathElement>, [stone, ghost, ...eyes]: Point[][]): void {
  [pathOf(stone!) + pathOf(ghost!), ...eyes.map(pathOf)].forEach((d, i) => paths[i]!.setAttribute("d", d));
}

/**
 * The hand-over from the page to the scene, as a match cut. The app mark draws itself where the stone will stand.
 * Once the scene has a frame, still dark, the lines take the exact outline of the stone and the title goes to the
 * place of its 3D caption. Then the moon comes on, its light comes over the ground, the lines go out, and the ghost
 * opens its eyes. A reader who scrolls, or who came to a later chapter, gets a short cross-fade.
 */
export function useOpening({
  root,
  hydrated,
  webgl,
  reduced,
  paused,
  title,
  opened,
  onOpen,
}: {
  root: RefObject<HTMLElement | null>;
  /** False while React takes over the prerendered page: what the browser supports is not known yet. */
  hydrated: boolean;
  webgl: boolean;
  reduced: boolean;
  paused: boolean;
  title: TitlePlace | null;
  opened: boolean;
  onOpen: (opened: true) => void;
}): void {
  const drawing = useRef<gsap.core.Timeline | null>(null);
  const show = useRef<gsap.core.Timeline | null>(null);

  useGSAP(
    (_, contextSafe) => {
      if (!webgl || !title) return;
      const open = () => {
        Object.assign(opening, LIT);
        story.invalidate?.();
        onOpen(true);
      };
      if (opened || reduced) return open();

      const select = gsap.utils.selector(root);
      const layer = select("[data-scene]");
      const svg = select("[data-mark]")[0] as unknown as SVGSVGElement;
      const paths = svg.querySelectorAll("path");
      const words = select("[data-title]")[0]!;
      const headings = select("h2[data-fade]");
      const headed = chapterPosition(story.progress) <= LEFT;

      /** The short way: the scene comes in under what is on screen. */
      const skip = contextSafe!(() => {
        stop();
        show.current?.kill();
        show.current = null;
        // Short, and an answer to the reader's own scroll, so a pause does not hold it. A paused scene draws on demand.
        const cut = gsap
          .timeline({ defaults: { duration: 0.3, ease: "power1.out" }, onUpdate: () => story.invalidate?.(), onComplete: open })
          .to(opening, { ...LIT, duration: 0.2 }, 0)
          .to(layer, { opacity: 1 }, 0)
          .to(svg, { opacity: 0 }, 0)
          .to(words, { opacity: 0 }, 0.1);
        // On a later chapter the page's own heading gives way to the caption of the scene.
        if (!headed) cut.to(headings, { opacity: 0 }, 0);
      });
      const stop = () => {
        window.removeEventListener("scroll", onScroll);
        window.removeEventListener("resize", skip);
      };
      const onScroll = () => chapterPosition(story.progress) > LEFT && skip();
      if (chapterPosition(story.progress) > LEFT) {
        skip();
        return;
      }
      window.addEventListener("scroll", onScroll, { passive: true });
      // The lines and the title would stand on the places of the old frame.
      window.addEventListener("resize", skip);

      const from = markOutlines([...paths].map((p) => p.getAttribute("d")!));
      const to = placeMark(svg);
      const box = words.getBoundingClientRect();
      const matrix = titleMatrix(title, box.left, box.top, parseFloat(getComputedStyle(words).fontSize));
      const way = { share: 0 };
      gsap.set(words, { transformOrigin: "0 0" });
      const land = () => {
        words.style.transform = titleTransform(matrix, way.share);
        const mix = (a: number, b: number) => a + (b - a) * way.share;
        drawOutlines(paths, from.map((line, i) => line.map(([x, y], k): Point => [mix(x, to[i]![k]![0]), mix(y, to[i]![k]![1])])));
      };
      // A scene that is ready at once waits for the lines, and the lines hurry.
      const draw = drawing.current;
      const left = draw ? draw.duration() - draw.time() : 0;
      const rest = Math.min(left, HURRY);
      if (left > rest) draw!.timeScale(left / rest);
      show.current = gsap
        .timeline({ delay: rest, onComplete: open })
        .to(way, { share: 1, duration: 0.55, ease: "power3.inOut", onUpdate: land }, 0)
        .to(layer, { opacity: 1, duration: 0.45, ease: "none" }, 0.1)
        // The caption stands under the title before the title goes, so the words never dim.
        .set(opening, { words: 1 }, 0.56)
        .to(words, { opacity: 0, duration: 0.25, ease: "none" }, 0.62)
        .to(opening, { moon: 1, duration: 0.6, ease: "power1.inOut" }, 0.5)
        .to(opening, { light: 1, duration: 0.8, ease: "power1.inOut" }, 0.75)
        .to(svg, { opacity: 0, duration: 0.6, ease: "power1.inOut" }, 0.85)
        .to(opening, { eyes: 1, duration: 0.3, ease: "power2.out" }, 1.45)
        .to(opening, { drift: 1, duration: 0.35, ease: "power1.in" }, 1.45);
      return stop;
    },
    { scope: root, dependencies: [webgl, reduced, title, opened], revertOnUpdate: true },
  );

  // The mark draws itself on while the scene loads, or for good.
  useGSAP(
    () => {
      const svg = root.current?.querySelector<SVGSVGElement>("[data-mark]");
      if (!svg || !hydrated) return;
      const paths = svg.querySelectorAll("path");
      Object.assign(opening, webgl && !reduced ? DARK : LIT);
      if (!webgl && reduced) return void gsap.set(paths, { fillOpacity: 1, strokeOpacity: 0 });
      const draw = gsap.timeline();
      drawing.current = draw;
      if (!reduced) draw.to(paths, { strokeDashoffset: 0, duration: 1, ease: "power2.inOut", stagger: 0.12 });
      // Lines only where a scene comes to fill them.
      if (!webgl) return void draw.to(paths, { fillOpacity: 1, strokeOpacity: 0, duration: 0.5, ease: "power1.out" }, "-=0.35");

      const place = () => {
        const outlines = placeMark(svg);
        // No motion: the lines are those of the stone from the start, and the scene comes in under them.
        if (!reduced) return;
        drawOutlines(paths, outlines);
        gsap.set(paths, { strokeDashoffset: 0 });
      };
      place();
      window.addEventListener("resize", place);
      return () => window.removeEventListener("resize", place);
    },
    { scope: root, dependencies: [hydrated, webgl, reduced, opened], revertOnUpdate: true },
  );

  // The pause button holds the lines and the lights where they are. After the timelines above are made.
  useEffect(() => {
    // For good, the mark is a picture and not a show: a page that is paused when its scene fails still gets it.
    if (webgl) drawing.current?.paused(paused);
    show.current?.paused(paused);
  }, [paused, title, webgl, reduced]);
}
