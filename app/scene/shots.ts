import { CHAPTERS } from "~/story/chapters";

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
  /**
   * The widest the caption may run, as a share of the frame width, so it wraps before it reaches the props. On a
   * screen wider than 16:9 it is a share of the 16:9 frame: there the caption grows with the height, not the width.
   */
  captionWidth?: number;
}

const SHOTS: Record<string, Shot> = {
  rip: { x: 1.6, y: 1.5, z: 12.5, lookX: 1.4, lookY: 4.3 },
  wall: { x: -0.5, y: 1.8, z: 15, lookX: 0.5, lookY: 4.4 },
  checkpoint: { x: 1, y: 1.6, z: 13.5, lookX: 0.4, lookY: 3.6 },
  trouble: { x: -1, y: 1.6, z: 14.5, lookX: 0, lookY: 3.6 },
  connect: { x: 0.5, y: 1.8, z: 15, lookX: 1, lookY: 4.4 },
  barrier: { x: 0, y: 1.8, z: 15, lookX: 0.8, lookY: 4.4 },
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
  barrier: { captionWidth: 0.6 },
  // Turned left, to keep all of the ghost that watches beside the device.
  relay: { x: -0.8, lookX: -0.4, captionWidth: 0.6 },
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
  // Far enough back for the whole board, which stands left of the middle: the rail runs down the right edge.
  checkpoint: { x: 1, lookX: 0.35, z: 17.2, caption: 0.27 },
  // The lamps up to the break, and the ghost that ends its walk beside it.
  trouble: { x: 0.9, lookX: 1.5 },
  // The phone, the arc and the wall: the tap and what it opens.
  connect: { x: -2, lookX: -1.5 },
  // The three barriers, and not the globe after them.
  barrier: { lookX: 0, z: 17 },
  // The device, the relay and the globe, which stand closer together here (see `RelayStation`).
  relay: { x: 0.3, lookX: 0.65, z: 20 },
  night: { x: 0.5, lookX: 1.5, z: 17 },
  // Low, so the ghost stands over the download button and not behind it.
  get: { x: 1.2, lookX: 1.2, y: 1.2, lookY: 4.2 },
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
