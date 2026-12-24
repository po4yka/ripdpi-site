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
  /** How deep the look point stands: 0, in the plane of the props, for every chapter but the last. */
  lookZ?: number;
  /** Height of the caption above the look point, as a share of the frame height. */
  caption?: number;
  /** The widest the caption may run, as a share of the frame width, so it wraps before it reaches the props. */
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
  relay: { captionWidth: 0.6 },
  night: { caption: 0.31 },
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
  // The three barriers, and not the globe after them.
  barrier: { lookX: 0, z: 17 },
  // The crate and the device: the delivery, and not the ghost that watches it.
  relay: { x: -1.1, lookX: -1.1, z: 16 },
  night: { x: 0.5, lookX: 1.5, z: 17 },
};

/** Half the height of the frame at a distance of 1 (the camera's field of view is 42 degrees). */
const HALF = Math.tan((21 * Math.PI) / 180);
/** The night grave, where the last shot stands: the end of the route. */
const END = CHAPTERS[CHAPTERS.length - 1]!.station;

let words = { aspect: 0, height: 0, right: -1, top: 0 };

/**
 * Where the button and its small print end on the screen: their right edge and their top edge, from -1 to 1 as the frame
 * is. Read from the page once for each size of the frame, so the shot follows the words whatever they come to hold.
 */
function wordsEnd(aspect: number, height: number) {
  if (words.aspect === aspect && words.height === height) return words;
  const block = document.querySelector<HTMLElement>("[data-interactive]");
  const page = block?.closest<HTMLElement>("[data-frame] > .relative");
  // The block fades in with a small move, so its place comes from its size and from the foot of the page's column.
  const foot = block && page ? block.offsetHeight + parseFloat(getComputedStyle(page).paddingBottom) : 250;
  const right = block?.getBoundingClientRect().right ?? 0;
  return (words = { aspect, height, right: (2 * right) / (aspect * height) - 1, top: (2 * foot) / height - 1 });
}

/**
 * The last shot, from the end of the route back along it. It is set by where things stand in the frame, from -1 to 1:
 * the vanishing point of the route (`vanish`, `horizon`), and the night ghost (`ghostX`, at the distance `ghostD`). The
 * camera stands high and almost over the road, so the cable shows past the props all the way to its end.
 */
function finale(aspect: number, height: number) {
  const { right, top } = wordsEnd(aspect, height);
  if (aspect > 1) {
    // The ghost is about 0.4 / aspect wide on each side with its glow. It keeps right of the words, and the road of it.
    const ghostX = Math.min(0.45, Math.max(0.22, right + 0.38 / aspect));
    return { x: END + 4.5, y: 8.2, z: 3, vanish: ghostX + 0.12, horizon: 0.2, ghostX, ghostD: 22 };
  }
  // On a tall screen the words cross the whole foot of the frame. The camera stands as high as puts the ground under the
  // ghost just over them, so the ghost is never behind the button.
  const [horizon, ghostD] = [0.26, 27];
  return { x: END + 7, y: (horizon - Math.min(0.05, top + 28 / height)) * HALF * ghostD, z: 4, vanish: -0.14, horizon, ghostX: -0.4, ghostD };
}

/** The last shot in world coordinates. It takes no `backOff`. */
export function finaleShot(aspect: number, height: number): Shot & { lookZ: number } {
  const { x, y, z, vanish, horizon } = finale(aspect, height);
  // Far enough down the route that a move of the pointer turns the frame only a little.
  const L = 40;
  return { x, y, z, lookX: x - L, lookY: y - L * horizon * HALF, lookZ: z + L * vanish * HALF * aspect, caption: 0.27 };
}

/** Where the night ghost stands in the last shot, beside the words and on the ground, and its size. */
export function finaleGhost(aspect: number, height: number): { x: number; z: number; scale: number } {
  const { x, y, z, vanish, horizon, ghostX, ghostD } = finale(aspect, height);
  // On a short tall screen the words leave little room under the caption, which ends at about 0.4: the ghost is smaller.
  const hem = horizon + (0.7 - y) / (HALF * ghostD);
  const scale = Math.min(1.35, ((0.4 - hem) * HALF * ghostD) / 3.3);
  return { x: x - ghostD, z: z - ghostD * (ghostX - vanish) * HALF * aspect, scale };
}

/** The shot of chapter `i` on a screen of this aspect and height, in world coordinates. */
export function shotAt(i: number, aspect: number, height: number): Shot {
  if (i >= CHAPTERS.length - 1) return finaleShot(aspect, height);
  const c = CHAPTERS[Math.max(0, i)]!;
  const s = { ...SHOTS[c.id]!, ...(aspect > 1 ? WIDE : TALL)[c.id] };
  return { ...s, x: c.station + s.x, lookX: c.station + s.lookX };
}

/**
 * Screens narrower than 16:9 see less width, so the camera backs off until the frame shows the width that a 16:9 screen shows, but not so far that the props shrink to the middle of a tall frame: past the limit the shot crops the station instead (see `TALL`).
 */
export function backOff(aspect: number): number {
  return Math.min(1.7, Math.max(1, 1.78 / aspect));
}
