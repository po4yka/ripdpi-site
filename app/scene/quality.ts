/**
 * What the renderer spends, from the full picture down. The scene steps down one level each time the frame rate
 * stays low, and never back up, so the picture does not flicker between levels.
 *
 * The pixels of the canvas are the largest cost. At 1.3 the captions are as sharp as at 1.5, because their edges are
 * drawn from a distance field. The samples stay: without them the thin rails of the fence break into dashes.
 */
export const QUALITY = [
  { dpr: 1.3, samples: 2, depthOfField: true, shadowMap: 2048 },
  { dpr: 1.3, samples: 2, depthOfField: false, shadowMap: 2048 },
  { dpr: 1.25, samples: 0, depthOfField: false, shadowMap: 1024 },
] as const;

export type Quality = (typeof QUALITY)[number];

/** A touch device starts one level down: its first seconds must not stutter while the monitor makes up its mind. */
export const startLevel = () => (window.matchMedia("(pointer: coarse)").matches ? 1 : 0);

/**
 * Below this many frames per second the scene is too expensive. One number for every screen: at 60 Hz it is one frame
 * in seven that comes late. A steady 60 is good on a faster screen too, and the 45 of 90 Hz and the 40 of 120 Hz are not.
 */
const LIMIT = 52;
/** No part of the slow stretch may be faster than this, so a few long frames among good ones are not a slow scene. */
const PART_LIMIT = 55;
/** Even frames look smooth down to here, and a screen of 48 or 50 Hz gives no more than that. */
const EVEN_LIMIT = 47;
/** The pace that browsers hold a page to when they save power. */
const CAP = 30;

/** The stretch that is judged: this many parts of at least this many milliseconds. One long frame fills one part. */
const PARTS = 4;
const PART_MS = 300;

/** Time that is not judged: while the scene loads and opens, and after a step or a gap. Both the time and the frames must pass. */
const LOAD_MS = 2000;
const SETTLE_MS = 1000;
const SETTLE_FRAMES = 10;

const sum = (ms: readonly number[]) => ms.reduce((a, b) => a + b, 0);
const rate = (ms: readonly number[]) => (1000 * ms.length) / sum(ms);
const middle = (ms: readonly number[]) => [...ms].sort((a, b) => a - b)[ms.length >> 1]!;
const isCap = (fps: number) => Math.abs(fps - CAP) < 1.5;

/** What the frame times of a stretch say. "capped": an even 30, from a browser that saves power or from a slow scene. */
export function judgePace(parts: readonly (readonly number[])[]): "good" | "slow" | "capped" {
  const frames = parts.flat();
  const fps = rate(frames);
  if (fps >= LIMIT || parts.some((part) => rate(part) >= PART_LIMIT)) return "good";
  const usual = middle(frames);
  const even = frames.filter((ms) => Math.abs(ms - usual) < usual * 0.15).length >= frames.length * 0.9;
  if (even && fps >= EVEN_LIMIT) return "good";
  return even && isCap(fps) ? "capped" : "slow";
}

/**
 * Takes the time of each frame, and says when the scene must step down. An even 30 gets one step as a trial: when the
 * pace is the same after it, the browser holds the page there, and a plainer picture would buy nothing.
 */
export function createPaceWatch() {
  let settleMs = LOAD_MS;
  let settleFrames = SETTLE_FRAMES;
  let last: number | undefined;
  let parts: number[][] = [];
  let part: number[] = [];
  /** The length of most frames before the last step. The stretch where a cap begins is uneven, but most frames show it. */
  let before = 0;

  /** Starts again after a gap. What is left of the load time stays. */
  const rest = () => {
    settleMs = Math.max(settleMs, SETTLE_MS);
    settleFrames = SETTLE_FRAMES;
    last = undefined;
    parts = [];
    part = [];
  };

  /** Leaves out the frame that comes next: work that is not the scene's own held it up. */
  const skip = () => {
    last = undefined;
  };

  const frame = (now: number): boolean => {
    const ms = last === undefined ? 0 : now - last;
    last = now;
    // Two calls in the same millisecond of a coarse clock are no frame to judge.
    if (ms <= 0) return false;
    if (settleMs > 0 || settleFrames > 0) {
      settleMs -= ms;
      settleFrames--;
      return false;
    }
    part.push(ms);
    if (sum(part) < PART_MS) return false;
    parts = [...parts, part].slice(-PARTS);
    part = [];
    if (parts.length < PARTS) return false;
    const pace = judgePace(parts);
    if (pace === "good" || (pace === "capped" && isCap(1000 / before))) return false;
    before = middle(parts.flat());
    rest();
    return true;
  };

  return { frame, rest, skip };
}
