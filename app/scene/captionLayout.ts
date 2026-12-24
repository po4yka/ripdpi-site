import * as THREE from "three";

import { backOff, cameraAt, type Clear, type Shot } from "./shots";

/** The captions stand in the landscape, behind the props, so the stone, the wall and the ghosts pass in front. */
export const DEPTH = -4.5;
export const LINE_HEIGHT = 0.92;
export const LETTER_SPACING = -0.045;
/** How far from the last camera its caption stands: behind the night ghost, before the first station. */
const FINALE_DEPTH = 26;
/** The foot of the page header and a gap, in CSS pixels: a caption starts under it. */
const HEADER = 84;
/** Type smaller than this, in CSS pixels, does not read: the caption takes the room of the props instead. */
const SMALLEST = 16;

export interface CaptionLayout {
  /** The caption with its line breaks. */
  text: string;
  /** The left edge and the middle of the block: on the plane at `DEPTH`, or in the last shot square to its view. */
  x: number;
  y: number;
  z: number;
  /** How the block is turned, in the last shot. */
  turn?: THREE.Quaternion;
  fontSize: number;
}

interface Frame {
  /** The canvas, in CSS pixels. */
  width: number;
  height: number;
  /** The vertical field of view, in degrees. */
  fov: number;
  /** The left edge of the page's own words, in CSS pixels. */
  left: number;
  /** Where the moon stands, as a point relative to the camera, if the caption can run into it. */
  moon?: THREE.Vector3;
}

/** The width of a line in ems, from the advances of Geist Bold rounded up, so a line is never wider than this. */
export function ems(line: string): number {
  let sum = 0;
  for (const ch of line) {
    sum += LETTER_SPACING;
    if (/[\s.,:;!'’Iijl]/.test(ch)) sum += 0.33;
    else if (/[frt\-1]/.test(ch)) sum += 0.45;
    else if (/[W@—]/.test(ch)) sum += 1.02;
    else if (/[mwM%]/.test(ch)) sum += 0.92;
    else sum += /[a-z]/.test(ch) ? 0.65 : 0.78;
  }
  return sum;
}

function wrap(caption: string, max: number): string[] {
  const lines: string[] = [];
  for (const word of caption.split(" ")) {
    const last = lines[lines.length - 1];
    if (last !== undefined && ems(`${last} ${word}`) <= max) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** What a line break costs: fewer lines win unless more lines let the type be larger by more than this. */
const BREAK = 0.85;

interface Fit {
  fontSize: number;
  lines: string[];
  score: number;
}

/** The best type size, up to `largest`, at which the caption fits in the room it has. */
function fit(caption: string, width: number, height: number, largest: number): Fit {
  let best: Fit | undefined;
  for (let fontSize = largest; fontSize > largest * 0.05; fontSize *= 0.98) {
    const lines = wrap(caption, width / fontSize);
    const score = fontSize * BREAK ** lines.length;
    if (best && score <= best.score) continue;
    if (lines.length * LINE_HEIGHT * fontSize > height || lines.some((line) => ems(line) * fontSize > width)) continue;
    best = { fontSize, lines, score };
  }
  return best ?? { fontSize: largest * 0.05, lines: [caption], score: 0 };
}

/** How far the camera is from its place while a caption shows, at the start and at the end (see `lerpShot`). */
export const PUSHES: readonly number[] = [1, 0.9];
/** The first caption is gone before the camera has come far. */
export const FIRST_PUSHES: readonly number[] = [1, 0.95];

/** The cameras of a shot, one for each push, at the place and with the aim of the `Director` in StoryScene. */
export function captionCameras(shot: Shot, aspect: number, fov: number, pushes: readonly number[]): THREE.PerspectiveCamera[] {
  const at = cameraAt(shot, aspect);
  return pushes.map((push) => {
    const camera = new THREE.PerspectiveCamera(fov, aspect);
    camera.position.set(at.x, at.y, at.z * push);
    camera.lookAt(at.lookX, at.lookY, 0);
    camera.updateMatrixWorld();
    return camera;
  });
}

/** The camera of the last shot, which looks along the route and takes no `backOff`. */
export function finaleCamera(shot: Shot, aspect: number, fov: number): THREE.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(fov, aspect);
  camera.position.set(shot.x, shot.y, shot.z);
  camera.lookAt(shot.lookX, shot.lookY, shot.lookZ!);
  camera.updateMatrixWorld();
  return camera;
}

/** The caption of the last shot stands square to that view, in its own frame, between the header and the middle. */
function layoutFinale(caption: string, shot: Shot, frame: Frame): CaptionLayout {
  const camera = finaleCamera(shot, frame.width / frame.height, frame.fov);
  const height = 2 * FINALE_DEPTH * Math.tan(THREE.MathUtils.degToRad(frame.fov / 2));
  const pixel = height / frame.height;
  // The camera goes on along the route, which spreads the frame a little: the block keeps off its edges by that much.
  const spread = 1.08;
  const width = pixel * frame.width;
  const left = (pixel * frame.left - width / 2) / spread;
  const right = (width / 2 - pixel * Math.min(frame.left, 32)) / spread;
  const top = (height / 2 - pixel * HEADER) / spread;
  const { fontSize, lines } = fit(caption, right - left, top, Math.min(height * 0.17, width * 0.12));
  const half = (lines.length * LINE_HEIGHT * fontSize) / 2;
  const at = new THREE.Vector3(left, Math.min(height * (shot.caption ?? 0.27), top - half), -FINALE_DEPTH).applyMatrix4(camera.matrixWorld);
  return { text: lines.join("\n"), x: at.x, y: at.y, z: at.z, turn: camera.quaternion.clone(), fontSize };
}

/**
 * Where a caption stands, so that all of it is in the frame and clear of the props for as long as it shows. The
 * edges come from the camera of the shot itself: a shot may turn or tilt, so the edges of the frame are not at the
 * same distance from the look point on both sides. `pushes` are the distances of the camera at the start and at the
 * end of its push in, as shares of the shot's own.
 */
export function layoutCaption(caption: string, shot: Shot, frame: Frame, pushes: readonly number[]): CaptionLayout {
  if (shot.lookZ !== undefined) return layoutFinale(caption, shot, frame);
  const aspect = frame.width / frame.height;
  const far = backOff(aspect);
  const cameras = captionCameras(shot, aspect, frame.fov, pushes);
  /** The point of the captions' plane that the camera sees behind `p`. */
  const behind = (camera: THREE.Camera, p: THREE.Vector3) => {
    const eye = camera.position;
    return p.clone().sub(eye).multiplyScalar((eye.z - DEPTH) / (eye.z - p.z)).add(eye);
  };
  const pixel = (camera: THREE.PerspectiveCamera, x: number, y: number) =>
    behind(camera, new THREE.Vector3((x / frame.width) * 2 - 1, 1 - (y / frame.height) * 2, 0).unproject(camera));
  const each = (points: (camera: THREE.PerspectiveCamera) => number[]) => cameras.flatMap(points);

  const { height } = frame;
  const right = frame.width - Math.min(frame.left, 32);
  const left = Math.max(...each((c) => [HEADER, height / 2].map((y) => pixel(c, frame.left, y).x)));
  const top = Math.min(...each((c) => [frame.left, right].map((x) => pixel(c, x, HEADER).y)));
  // On a short screen the header takes a large share: the lines shrink to end at the middle, above the props.
  const middle = Math.max(...each((c) => [frame.left, right].map((x) => pixel(c, x, height / 2).y)));
  const end = Math.min(
    ...each((c) => [HEADER, height / 2].map((y) => pixel(c, right, y).x)),
    ...each((c) => (frame.moon ? [behind(c, frame.moon.clone().add(c.position)).x] : [])),
  );

  const distance = shot.z * far - DEPTH;
  const frameHeight = 2 * distance * Math.tan(THREE.MathUtils.degToRad(frame.fov / 2));
  const largest = Math.min(frameHeight * 0.17, frameHeight * aspect * 0.12);

  const places = (shot.clear ?? [{}]).map(({ leftOf, above }: Clear) => {
    const stop = leftOf ? Math.min(end, ...each((c) => [behind(c, new THREE.Vector3(leftOf[0], 0, leftOf[1])).x])) : end;
    const foot = above ? Math.max(middle, ...each((c) => [behind(c, new THREE.Vector3(0, above[0], above[1])).y])) : middle;
    return { foot, ...fit(caption, stop - left, top - foot, largest) };
  });
  const best = places.reduce((a, b) => (b.score > a.score ? b : a));
  // A page zoomed far in is so short that the props leave no room at all: there the caption
  // may cross them, down to near the foot of the frame.
  const low = Math.max(...each((c) => [frame.left, right].map((x) => pixel(c, x, height * 0.9).y)));
  const readable = (best.fontSize / frameHeight) * height >= SMALLEST;
  const { foot, fontSize, lines } = readable ? best : { foot: low, ...fit(caption, end - left, top - low, largest) };
  const half = (lines.length * LINE_HEIGHT * fontSize) / 2;
  const y = Math.min(top - half, Math.max(foot + half, shot.lookY + frameHeight * (shot.caption ?? 0.27)));
  return { text: lines.join("\n"), x: left, y, z: DEPTH, fontSize };
}
