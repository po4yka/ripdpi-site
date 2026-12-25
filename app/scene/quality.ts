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
