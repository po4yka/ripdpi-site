import { CHAPTERS } from "~/story/chapters";
import { SHEET, SHEET_HALF_WIDTH, SHEET_HEM } from "~/story/ghost";
import { cameraAt, FOV, sideShot } from "./shots";

// No three.js here: the page places the drawn mark before the scene loads.

export const TOMB_W = 5;
export const TOMB_H = 6.3;
export const TOMB_D = 1.1;
export const TOMB_BEVEL = 0.08;
/** The front of the stone: the face of the panel that carries the carving. */
export const TOMB_FRONT = TOMB_D / 2 + TOMB_BEVEL;
/** The panel stands out from the stone by this, and the carving goes almost through it. */
export const PANEL = 0.13;
/** The block that the stone stands in: its width, its height, its depth and the height of its middle. */
export const BASE = { w: TOMB_W * 1.18, h: 0.75, d: TOMB_D * 1.5, y: 0.125 };
/** Where the first ghost waits in front of the stone, and its size. */
export const GHOST_AT = { y: 1, z: TOMB_FRONT + 0.05, scale: 1.4 };
/** The eyes of a ghost, in its own units: the height over the hem, half the gap, and half the width of one eye. */
export const EYES = { y: 2.2, x: 0.52, w: 0.155 };

export type Point = readonly [x: number, y: number];

/** A closed outline, clockwise on screen, and its corners in the same order: what two outlines must agree on to turn into each other. */
export interface Outline {
  points: Point[];
  corners: Point[];
}

/** The first camera of the story, as a map from the world to the pixels of a frame of this size. */
function firstCamera(width: number, height: number): (x: number, y: number, z: number) => Point {
  const cam = cameraAt(sideShot(0, width / height), width / height);
  const [dx, dy, dz] = [cam.lookX - cam.x, cam.lookY - cam.y, -cam.z];
  const flat = Math.hypot(dx, dz);
  const long = Math.hypot(flat, dy);
  const zoom = height / 2 / Math.tan((FOV * Math.PI) / 360);
  return (x, y, z) => {
    const [px, py, pz] = [x - cam.x, y - cam.y, z - cam.z];
    const along = (px * dx + pz * dz) / flat;
    const depth = (along * flat + py * dy) / long;
    return [width / 2 + (((pz * dx - px * dz) / flat) * zoom) / depth, height / 2 - (((py * flat - along * dy) / long) * zoom) / depth];
  };
}

/** The outline of the ghost's sheet, y up from its hem, in its own units. */
function sheetPoints(): Point[] {
  const points: Point[] = [];
  let from: Point = [0, 0];
  for (const [command, ...n] of SHEET) {
    const ends = Array.from({ length: n.length / 2 }, (_, i): Point => [n[i * 2]! / 10, (SHEET_HEM - n[i * 2 + 1]!) / 10]);
    const curve = [from, ...ends];
    for (let k = 1; k <= 12; k++) {
      if (command === "M") break;
      // De Casteljau: a curve of any degree.
      let row = curve;
      while (row.length > 1) row = row.slice(1).map((p, i): Point => [row[i]![0] + ((p[0] - row[i]![0]) * k) / 12, row[i]![1] + ((p[1] - row[i]![1]) * k) / 12]);
      points.push(row[0]!);
    }
    from = ends[ends.length - 1]!;
    if (command === "M") points.push(from);
  }
  return points;
}

/** Where the first shot shows the stone, its ghost and the two closed eyes (right, left) in a frame of this size. */
export function firstOutlines(width: number, height: number): { outlines: Outline[]; box: { x: number; top: number; foot: number } } {
  const project = firstCamera(width, height);
  const x0 = CHAPTERS[0]!.station;
  const r = TOMB_W / 2 + TOMB_BEVEL;
  const spring = TOMB_H - TOMB_W / 2;
  // The widest cut of the stone: its bevel ends here, behind the panel.
  const face = TOMB_FRONT - PANEL - TOMB_BEVEL;
  const top = BASE.y + BASE.h / 2;
  const stone = [
    ...[[-BASE.w / 2, 0], [-BASE.w / 2, top]].map(([x, y]) => project(x0 + x!, y!, BASE.d / 2)),
    project(x0 - r, top, face),
    ...Array.from({ length: 49 }, (_, i) => {
      const a = Math.PI * (1 - i / 48);
      return project(x0 + r * Math.cos(a), spring + r * Math.sin(a), face);
    }),
    project(x0 + r, top, face),
    ...[[BASE.w / 2, top], [BASE.w / 2, 0]].map(([x, y]) => project(x0 + x!, y!, BASE.d / 2)),
  ];
  const onGhost = (x: number, y: number, z: number) =>
    project(x0 + x * GHOST_AT.scale, GHOST_AT.y + y * GHOST_AT.scale, GHOST_AT.z + z * GHOST_AT.scale);
  // The sheet is about 0.6 thick at the eyes. A closed eye is a lid: a flat oval.
  const eyes = [1, -1].map((side): Outline => {
    const points = Array.from({ length: 24 }, (_, i) => {
      const a = (i / 24) * Math.PI * 2;
      return onGhost(side * EYES.x + EYES.w * Math.sin(a), EYES.y + 0.02 * Math.cos(a), 0.6);
    });
    return { points, corners: [points[0]!, points[12]!] };
  });
  const half = SHEET_HALF_WIDTH / 10;
  return {
    outlines: [
      { points: stone, corners: [stone[0]!, stone[1]!, stone[2]!, stone[27]!, stone[52]!, stone[53]!, stone[54]!] },
      { points: sheetPoints().map(([x, y]) => onGhost(x, y, 0)), corners: [onGhost(0, 2, 0), onGhost(half, 0, 0), onGhost(-half, 0, 0)] },
      ...eyes,
    ],
    /** The box of the stone, for the mark before it takes the stone's own shape. */
    box: { x: project(x0, 0, face)[0], top: project(x0, spring + r, face)[1], foot: project(x0, 0, BASE.d / 2)[1] },
  };
}
