import * as THREE from "three";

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
  // The device in front, and the line up to the break.
  trouble: { x: -1.2, lookX: -0.2 },
  // The phone, the arc and the wall: the tap and what it opens.
  connect: { x: -2.7, lookX: -2.2, z: 14 },
  // The three barriers, and not the globe after them.
  barrier: { lookX: 0, z: 17 },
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

/** A place in the frame of a shot: from the middle, in half frames, and the share of the frame height it fills. */
export interface Framed {
  right: number;
  up: number;
  share: number;
}

const FOV = 42;
const cam = new THREE.Vector3();
const ahead = new THREE.Vector3();
const side = new THREE.Vector3();
const over = new THREE.Vector3();

/**
 * Where a prop of this height stands so that it fills its share of the frame of chapter `i`, whatever the screen
 * measures. `p` is the progress in the chapter: the prop keeps its size while the camera pushes in. It gives the
 * middle of the prop, and the turn about y that makes it face the camera.
 */
export function placeInFrame(i: number, aspect: number, p: number, height: number, at: Framed, out: THREE.Vector3): number {
  const shot = shotAt(i, aspect);
  const far = backOff(aspect);
  cam.set(shot.x, shot.y + (far - 1) * 1.6, shot.z * far * (1 - 0.1 * smoothstep(0, 0.6, p)));
  ahead.set(shot.lookX, shot.lookY + (far - 1) * 0.8, 0).sub(cam).normalize();
  side.crossVectors(ahead, THREE.Object3D.DEFAULT_UP).normalize();
  over.crossVectors(side, ahead);
  const half = height / at.share / 2;
  const distance = half / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  out.copy(cam).addScaledVector(ahead, distance).addScaledVector(side, at.right * half * aspect).addScaledVector(over, at.up * half);
  return Math.atan2(cam.x - out.x, cam.z - out.z);
}
