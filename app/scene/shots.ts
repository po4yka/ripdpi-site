import { CHAPTERS } from "~/story/chapters";
import { smoothstep } from "~/story/progress";

/**
 * Where the camera stands for each chapter, relative to the chapter's station: low, close, looking up a little, so
 * the props stand against the lighter sky at the horizon. `z` is the distance on a landscape screen; portrait
 * screens back off from it.
 */
export interface Shot {
  x: number;
  y: number;
  z: number;
  lookX: number;
  lookY: number;
  /** Height of the caption above the look point, as a share of the frame height. */
  caption?: number;
  /** The widest the caption may run, as a share of the frame width, so it wraps before it reaches the props. */
  captionWidth?: number;
  /** How far the camera moves along the road during the chapter, to keep up with its action. */
  travel?: number;
}

const SHOTS: Record<string, Shot> = {
  rip: { x: 1.6, y: 1.5, z: 12.5, lookX: 1.4, lookY: 4.3 },
  wall: { x: -0.5, y: 1.8, z: 15, lookX: 0.5, lookY: 4.4 },
  checkpoint: { x: 1, y: 1.6, z: 13.5, lookX: 0.4, lookY: 3.6 },
  trouble: { x: -1, y: 1.6, z: 14.5, lookX: 0, lookY: 3.6 },
  connect: { x: 0.5, y: 1.8, z: 15, lookX: 1, lookY: 4.4 },
  barrier: { x: 0.4, y: 1.8, z: 15.5, lookX: 1, lookY: 4.4 },
  relay: { x: 0, y: 1.6, z: 14, lookX: 0.6, lookY: 3.8 },
  night: { x: -0.5, y: 1.5, z: 13, lookX: 0.5, lookY: 3.8 },
  get: { x: 2.5, y: 3.2, z: 19, lookX: 2.5, lookY: 6.2 },
};

/**
 * What a landscape screen changes: there the caption stands beside the props, not above them, so each shot keeps the
 * sky at the caption's place clear of the fixed props (the stone, the wall, the gantry's board).
 */
const WIDE: Record<string, Partial<Shot>> = {
  rip: { caption: 0.4 },
  wall: { captionWidth: 0.33 },
  checkpoint: { x: -2, lookX: -2.6, captionWidth: 0.32 },
  // On two lines the words end before the moon, and the ghost stands right of the second.
  trouble: { captionWidth: 0.45 },
  // The ghost that taps stands left of the device, nearer the camera: the shot turns left to keep all of it.
  connect: { x: -1.2, lookX: -0.7, caption: 0.32 },
  // On one line these two run into the moon, so they take two.
  barrier: { x: -1.1, lookX: -0.5, captionWidth: 0.6, travel: 1.7 },
  relay: { captionWidth: 0.6 },
  night: { caption: 0.31 },
  // The download button stands at the foot of the frame on the left: the stone and the ghost keep to the right of it.
  get: { x: -3.5, lookX: -3.5, z: 22.5 },
};

/**
 * What a portrait screen changes: it sees a narrow slice, so each shot turns to the one prop that tells the chapter
 * and lets the rest of the station run out of frame.
 */
const TALL: Record<string, Partial<Shot>> = {
  // The shot turns left and up, and the caption takes three short lines: the moon and the scanner stand right of it.
  wall: { x: 0.4, lookX: -0.4, lookY: 5, caption: 0.33, captionWidth: 0.66 },
  // The caption comes down from the moon's place to stand just over the board.
  checkpoint: { x: -0.1, lookX: -0.7, caption: 0.3 },
  trouble: { x: -2, lookX: -1 },
  // The phone, the arc and the wall: the tap and what it opens.
  connect: { x: -2, lookX: -1.5 },
  // The packet at one barrier, large enough to read: the camera goes along with it to the globe.
  barrier: { x: -6.1, lookX: -6.1, z: 14, travel: 12.7 },
  // The crate and the device: the delivery, and not the ghost that watches it.
  relay: { x: -1.1, lookX: -1.1, z: 16 },
  night: { x: 0.5, lookX: 1.5, z: 17 },
  get: { x: 1.2, lookX: 1.2 },
};

/** The shot of chapter `i` on a screen of this aspect, in world coordinates. */
export function shotAt(i: number, aspect: number): Shot {
  const c = CHAPTERS[Math.min(CHAPTERS.length - 1, Math.max(0, i))]!;
  const s = { ...SHOTS[c.id]!, ...(aspect > 1 ? WIDE : TALL)[c.id] };
  return { ...s, x: c.station + s.x, lookX: c.station + s.lookX };
}

/**
 * Screens narrower than 16:9 see less width, so the camera backs off until the frame shows the width that a 16:9 screen shows, but not so far that the props shrink to the middle of a tall frame: past the limit the shot crops the station instead (see `TALL`).
 */
export function backOff(aspect: number): number {
  return Math.min(1.7, Math.max(1, 1.78 / aspect));
}

/** How far the camera has moved along the road at story position `c`. It gives the place back on the way to the next station. */
export function travelAt(c: number, aspect: number): number {
  const i = Math.min(CHAPTERS.length - 1, Math.max(0, Math.floor(c)));
  const id = CHAPTERS[i]!.id;
  const travel = (aspect > 1 ? WIDE : TALL)[id]?.travel ?? SHOTS[id]!.travel ?? 0;
  if (!travel) return 0;
  // Three moves with a rest after each: at the second barrier, at the third and at the globe.
  const p = c - i;
  const share = 0.28 * smoothstep(0.23, 0.33, p) + 0.35 * smoothstep(0.375, 0.45, p) + 0.37 * smoothstep(0.495, 0.55, p);
  return travel * share * (1 - smoothstep(0.6, 1, p));
}

/** The eased travel of the camera, set by the director for every frame. The captions move with it. */
export const dolly = { x: 0 };
