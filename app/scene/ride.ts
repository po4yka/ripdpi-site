import * as THREE from "three";

import { CHAPTERS } from "~/story/chapters";
import { smoothstep } from "~/story/progress";

/**
 * The ride: between "One tap." and "Straight through." the camera becomes the packet. It goes to the port on top of
 * the device, turns down the tunnel, flies through the wall with the small ghosts, and swings back side-on. The pose is
 * a function of the story position alone, so it runs both ways and stands wherever the reader stops.
 */
const RIDE = CHAPTERS.findIndex((c) => c.id === "connect");
const X0 = CHAPTERS[RIDE]!.station;

/** The radius of the tunnel. */
export const TUBE_R = 0.5;
/** The wall of the connect station: its middle, its height, and its width and depth. */
export const WALL = { x: X0 + 1.6, h: 6.25, w: 2.2 };

/** The path of the tunnel: it leaves the port on the device straight up, then bends toward the wall. */
export const TUNNEL = new THREE.CatmullRomCurve3([
  new THREE.Vector3(X0 - 5, 3.45, 0),
  new THREE.Vector3(X0 - 4.8, 4.35, 0),
  new THREE.Vector3(X0 - 2, 5.2, 0),
  new THREE.Vector3(WALL.x, 4.6, 0),
  new THREE.Vector3(X0 + 5, 4.2, 0),
  new THREE.Vector3(X0 + 7.4, 2.6, 0),
]);
export const TUNNEL_LENGTH = TUNNEL.getLength();

/** Where the tunnel goes into the wall and comes out of it: the share of its length, and the place. */
export const HOLES = [-1, 1].map((side) => {
  let u = 0;
  while (u < 1 && TUNNEL.getPointAt(u).x < WALL.x + (side * WALL.w) / 2) u += 0.005;
  return { u, at: TUNNEL.getPointAt(u) };
});

/** The part of the tunnel that the camera rides: from just over the port to the clear air behind the wall. */
const ENTER = 0.075;
const LEAVE = HOLES[1]!.u + 0.09;
/** How far down the tunnel the camera looks. */
const AHEAD = 2.6 / TUNNEL_LENGTH;

/** The ride in story units, from the start of its chapter. It ends before the place where a link to the next one lands. */
const FROM = 0.6;
const TO = 1.08;

/** What the ride tells the props of the tunnel, set by the director for every frame. */
export const ride = {
  /** 1 while the camera rides, 0 while it stands side-on. */
  on: 0,
  /** Where the camera is in the tunnel, as a share of its length. */
  u: 0,
};

/** Where the camera stands, where it looks, and its vertical field of view. */
export interface Pose {
  at: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
}

/** Story position from the start of the ride's chapter, or null outside the ride. */
export function ridePosition(c: number): number | null {
  const q = c - RIDE;
  return q > FROM && q < TO ? q : null;
}

const toA = new THREE.Vector3();
const toB = new THREE.Vector3();

/** Moves the pose `a` toward `b` by `share`. The direction turns the short way; a line between the look points would swing through the camera. */
export function blendPose(a: Pose, b: Pose, share: number): void {
  toA.copy(a.look).sub(a.at);
  toB.copy(b.look).sub(b.at);
  const reach = THREE.MathUtils.lerp(toA.length(), toB.length(), share);
  a.at.lerp(b.at, share);
  a.look.copy(toA.normalize().lerp(toB.normalize(), share).normalize()).multiplyScalar(reach).add(a.at);
  a.fov += (b.fov - a.fov) * share;
}

/**
 * Whether the camera takes the ride: the wish for the story position `c` on its way to `target`. It is made on the way
 * in, and it holds: a jump over chapters passes by side-on. On the ride it changes only for a reader who is far ahead,
 * or who stops here.
 */
export function wantsRide(c: number, target: number, now: boolean): boolean {
  const gap = Math.abs(target - c);
  if (ridePosition(c) === null) return gap < 0.9;
  return now ? gap < 1.5 : ridePosition(target) !== null;
}

/** How much of the camera belongs to the ride: 0 at both ends, 1 from the turn into the tunnel to the way out. */
export const rideHold = (c: number) => smoothstep(FROM, 0.7, c - RIDE) * (1 - smoothstep(1, TO, c - RIDE));

/**
 * The fastest that the story may pass, in chapters a second. The ride is two quarter turns in half a screen of scroll:
 * at the speed of a flick, or of a chapter key, it would make the reader sick. So the scene takes its time there, and
 * the scroll itself stays free.
 */
export function ridePace(c: number): number {
  const q = c - RIDE;
  const zone = smoothstep(0.45, 0.66, q) * (1 - smoothstep(1.02, 1.2, q));
  return 0.145 + 5 * (1 - zone) ** 2;
}

/** The fastest that a jump over chapters passes by, in chapters a second. */
const PASS = 6.5;

/** The story position that the scene shows, and its speed in chapters a second. */
export interface Motion {
  at: number;
  speed: number;
}

/**
 * How fast the scene follows the scroll. It is a critically damped spring: 98% of a jump is done after 5.8 / FOLLOW
 * seconds, and a steady scroll is 2 / FOLLOW seconds ahead.
 */
const FOLLOW = 6.5;

/**
 * Moves the story position toward `target`. This is the one lag between the scroll and the camera. The speed has no
 * steps, so the notches of a wheel do not show, and the position never passes a target that stands. `rides` is the
 * share of the ride in the camera: the ride has its own pace, and a jump that passes by it does not.
 */
export function follow(m: Motion, target: number, rides: number, dt: number): void {
  if (dt <= 0) return;
  const gap = m.at - target;
  // A reader who turns back brings the target nearer at once. More speed than this would carry the scene past it.
  const most = -FOLLOW * gap;
  if (m.speed * most >= 0 && Math.abs(m.speed) > Math.abs(most)) m.speed = most;
  const decay = Math.exp(-FOLLOW * dt);
  const pull = (m.speed + FOLLOW * gap) * dt;
  const step = target + (gap + pull) * decay - m.at;
  const pace = THREE.MathUtils.lerp(PASS, ridePace(m.at), rides);
  if (Math.abs(step) > pace * dt) {
    m.speed = Math.sign(step) * pace;
    m.at += m.speed * dt;
  } else {
    m.speed = (m.speed - FOLLOW * pull) * decay;
    m.at += step;
  }
  // The end of the way is too small to see, and a scene that is there can rest.
  if (Math.abs(m.at - target) < 1e-4 && Math.abs(m.speed) < 1e-3) {
    m.at = target;
    m.speed = 0;
  }
}

const from = new THREE.Vector3();
const aim = new THREE.Vector3();
const enter = TUNNEL.getPointAt(ENTER);
const leave = TUNNEL.getPointAt(LEAVE);

const yawOf = (d: THREE.Vector3) => Math.atan2(d.x, -d.z);
const pitchOf = (d: THREE.Vector3) => Math.atan2(d.y, Math.hypot(d.x, d.z));

/**
 * The pose at `q` (see `ridePosition`), on the way from the side-on pose `a` to the side-on pose `b`. The camera is on
 * the tunnel's own curve; what is left of `a` and `b` is added to it and eases out and in, so there is no seam. The
 * direction turns by yaw and pitch, never by roll.
 */
export function ridePose(q: number, a: Pose, b: Pose, aspect: number, out: Pose): Pose {
  // Even in the middle, soft at both ends: the wall must not flash past.
  const run = smoothstep(0.72, 0.84, q) * 0.38 + smoothstep(0.76, 0.98, q) * 0.62;
  ride.u = ENTER + (LEAVE - ENTER) * run;
  const near = smoothstep(FROM, 0.8, q);
  // Up first, so the camera comes in over the top of the device and not through it.
  const rise = smoothstep(FROM, 0.76, q);
  // Out to the side first, clear of the globe and of the ghost that waits, and then along.
  const away = smoothstep(0.92, TO, q);
  const aside = smoothstep(0.9, 1.04, q);
  TUNNEL.getPointAt(ride.u, out.at);
  from.copy(a.at).sub(enter);
  out.at.x += from.x * (1 - near);
  out.at.y += from.y * (1 - rise);
  out.at.z += from.z * (1 - near);
  from.copy(b.at).sub(leave);
  out.at.x += from.x * away;
  out.at.y += from.y * away;
  out.at.z += from.z * aside;

  // First to the port, then down the tunnel, then to the side again.
  const toPort = smoothstep(FROM, 0.72, q);
  // A portrait screen sees a third of the width: it keeps the port in the frame for longer, and turns back sooner.
  const tall = aspect <= 1;
  const toTunnel = tall ? smoothstep(0.69, 0.82, q) : smoothstep(0.65, 0.81, q);
  const toSide = tall ? smoothstep(0.88, 1.05, q) : smoothstep(0.91, TO, q);
  let yaw = yawOf(aim.copy(a.look).sub(a.at));
  let pitch = pitchOf(aim);
  aim.copy(enter).sub(a.at);
  const [portYaw, portPitch] = [yawOf(aim), pitchOf(aim)];
  aim.copy(TUNNEL.getPointAt(Math.min(1, ride.u + AHEAD), from)).sub(TUNNEL.getPointAt(ride.u));
  // The tunnel rises and falls; the view follows by a part of that, so the horizon stays calm.
  const [tunnelYaw, tunnelPitch] = [yawOf(aim), pitchOf(aim) * 0.65];
  aim.copy(b.look).sub(b.at);
  yaw += (portYaw - yaw) * toPort;
  yaw += (tunnelYaw - yaw) * toTunnel;
  yaw += (yawOf(aim) - yaw) * toSide;
  pitch += (portPitch - pitch) * toPort;
  pitch += (tunnelPitch - pitch) * toTunnel;
  pitch += (pitchOf(aim) - pitch) * toSide;
  // At each end the look point is as far off as that of the shot there. The pointer swings the camera about that point,
  // so a point that jumps nearer or farther would show.
  let reach = a.look.distanceTo(a.at);
  reach += (6 - reach) * toTunnel;
  reach += (b.look.distanceTo(b.at) - reach) * toSide;
  out.look.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(reach).add(out.at);

  // Wider in the tunnel, so its walls are in the frame; more on a portrait screen, which sees a third of the width.
  const wide = tall ? 64 : 56;
  out.fov = a.fov + (wide - a.fov) * smoothstep(0.66, 0.82, q) * (1 - smoothstep(0.92, TO, q));
  return out;
}
