import * as THREE from "three";

import { CHAPTERS } from "~/story/chapters";
import { smoothstep } from "~/story/progress";

/**
 * A place for a caption that is clear of the props, relative to the chapter's station: left of the edge at `leftOf`
 * (x, z), above the top at `above` (y, z), or both. `z` is how near the viewer that edge stands.
 */
export interface Clear {
  leftOf?: readonly [x: number, z: number];
  above?: readonly [y: number, z: number];
}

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
  /** The places for the caption that are clear of the props. It takes the one that lets it be largest. */
  clear?: readonly Clear[];
  /** How far the camera moves along the road during the chapter, to keep up with its action. */
  travel?: number;
}

/** The vertical field of view of every shot. The ride through the tunnel widens it for a moment. */
export const FOV = 42;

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
 * What a landscape screen changes: there the caption stands beside the props, not above them, so each shot names the
 * props next to the sky at the caption's place (the stone, the wall, the gantry's board, a ghost that goes by).
 */
const WIDE: Record<string, Partial<Shot>> = {
  // Over the stone; on a short screen, where the header leaves no room there, on two lines beside it.
  rip: { caption: 0.4, clear: [{ above: [6.5, 0.6] }, { leftOf: [-2.85, 0.6] }] },
  wall: { clear: [{ leftOf: [-0.1, 0] }] },
  // Left of the board, and over the name that the ghost carries. The shot looks up, so there is sky for the words.
  checkpoint: { x: -2, lookX: -2.6, lookY: 4.3, clear: [{ leftOf: [-3.5, -0.4], above: [5.05, 1.5] }] },
  // Over the ghost that walks the line, and the shot looks up here too.
  trouble: { lookY: 4.7, clear: [{ above: [5.9, 0.8] }] },
  // The ghost that taps stands left of the device, nearer the camera: the shot turns left to keep all of it.
  connect: { x: -1.2, lookX: -0.7, caption: 0.32, clear: [{ leftOf: [0.3, 0], above: [5.8, 0.3] }] },
  // Over the numbers of the gates.
  barrier: { x: -1.1, lookX: -0.5, travel: 1.7, clear: [{ above: [4.8, 0] }] },
  // Turned left, to keep all of the ghost that watches beside the device.
  relay: { x: -0.8, lookX: -0.4 },
  // Over the stone, or left of it.
  night: { caption: 0.31, clear: [{ above: [6.6, -1] }, { leftOf: [2.2, -1.5] }] },
  // The download button stands at the foot of the frame on the left: the stone and the ghost keep to the right of it.
  get: { x: -3.5, lookX: -3.5, z: 22.5 },
};

/**
 * What a portrait screen changes: it sees a narrow slice, so each shot turns to the one prop that tells the chapter
 * and lets the rest of the station run out of frame.
 */
const TALL: Record<string, Partial<Shot>> = {
  // The shot turns left and up, and the caption takes three short lines: the moon and the scanner stand right of it.
  wall: { x: 0.4, lookX: -0.4, lookY: 5, caption: 0.33, clear: [{ leftOf: [0, 0] }] },
  // The caption comes down from the moon's place to stand just over the board.
  // Far enough back for the whole board, which stands left of the middle: the rail runs down the right edge.
  checkpoint: { x: 1, lookX: 0.35, z: 17.2, caption: 0.27 },
  // The lamps up to the break, and the ghost that ends its walk beside it.
  trouble: { x: 0.9, lookX: 1.5 },
  // The phone, the arc and the wall: the tap and what it opens.
  connect: { x: -2.7, lookX: -2.2, z: 14 },
  // The packet at one barrier, large enough to read: the camera goes along with it to the globe.
  barrier: { x: -6.1, lookX: -6.1, z: 14, travel: 12.7 },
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
  const clear = s.clear?.map(({ leftOf, above }) => ({ leftOf: leftOf && ([c.station + leftOf[0], leftOf[1]] as const), above }));
  return { ...s, x: c.station + s.x, lookX: c.station + s.lookX, clear };
}

/**
 * Screens narrower than 16:9 see less width, so the camera backs off until the frame shows the width that a 16:9 screen shows, but not so far that the props shrink to the middle of a tall frame: past the limit the shot crops the station instead (see `TALL`).
 */
export function backOff(aspect: number): number {
  return Math.min(1.7, Math.max(1, 1.78 / aspect));
}

/** Where the camera stands and looks for a shot on a screen of this aspect: portrait screens back off and rise. */
export function cameraAt(shot: Pick<Shot, "x" | "y" | "z" | "lookX" | "lookY">, aspect: number) {
  const far = backOff(aspect);
  return { x: shot.x, y: shot.y + (far - 1) * 1.6, z: shot.z * far, lookX: shot.lookX, lookY: shot.lookY + (far - 1) * 0.8 };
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

/** A place in the frame of a shot: from the middle, in half frames, and the share of the frame height it fills. */
export interface Framed {
  right: number;
  up: number;
  share: number;
}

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
  const from = cameraAt(shotAt(i, aspect), aspect);
  cam.set(from.x, from.y, from.z * (1 - 0.1 * smoothstep(0, 0.6, p)));
  ahead.set(from.lookX, from.lookY, 0).sub(cam).normalize();
  side.crossVectors(ahead, THREE.Object3D.DEFAULT_UP).normalize();
  over.crossVectors(side, ahead);
  const half = height / at.share / 2;
  const distance = half / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  out.copy(cam).addScaledVector(ahead, distance).addScaledVector(side, at.right * half * aspect).addScaledVector(over, at.up * half);
  return Math.atan2(cam.x - out.x, cam.z - out.z);
}
