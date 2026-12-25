import { expect, test } from "@playwright/test";
import * as THREE from "three";

import { follow, ridePace, ridePose, ridePosition, wantsRide, type Motion, type Pose } from "../app/scene/ride";
import { FOV } from "../app/scene/shots";

const pose = (x: number, z: number): Pose => ({ at: new THREE.Vector3(x, 1.8, z), look: new THREE.Vector3(x + 0.5, 4.4, 0), fov: FOV });
const START = 4.6;
const END = 5.08;

for (const [screen, aspect] of [["landscape", 1.6], ["portrait", 0.46]] as const) {
  test(`the ride through the tunnel has no jump and no seam on a ${screen} screen`, () => {
    const [from, to] = [pose(71, 13.5), pose(90, 15)];
    let last = from;
    let seen = 0;
    for (let c = START + 1e-6; c < END; c += 0.0005) {
      const q = ridePosition(c);
      expect(q).not.toBeNull();
      const now = ridePose(q!, from, to, aspect, pose(0, 0));
      const turn = now.look.clone().sub(now.at).angleTo(last.look.clone().sub(last.at));
      expect(now.at.distanceTo(last.at), `step at ${c}`).toBeLessThan(0.2);
      expect(THREE.MathUtils.radToDeg(turn), `turn at ${c}`).toBeLessThan(1);
      // The look point too: a camera that lags swings about it.
      expect(now.look.distanceTo(last.look), `look at ${c}`).toBeLessThan(0.4);
      if (now.at.z < 0.01) seen++;
      last = now;
    }
    expect(last.at.distanceTo(to.at)).toBeLessThan(0.01);
    expect(last.look.distanceTo(to.look)).toBeLessThan(0.01);
    // A good part of the way is in the tunnel itself.
    expect(seen).toBeGreaterThan(150);
  });
}

test("the ride is for a reader who scrolls, not for a jump over chapters", () => {
  // The links and the keys land past the end of the ride.
  expect(ridePosition(5.12)).toBeNull();
  expect(wantsRide(4.12, 5.12, true)).toBe(false);
  expect(wantsRide(4.59, 5.12, false)).toBe(true);
  expect(wantsRide(4.59, 7.12, true)).toBe(false);
  // Passing by, the camera does not turn in when the end of the jump comes near; it does for a reader who stops here.
  expect(wantsRide(4.8, 5.12, false)).toBe(false);
  expect(wantsRide(4.8, 4.8, false)).toBe(true);
});

/** Runs the story after `target` for `seconds`, and gives the position after each frame. */
function run(m: Motion, target: (t: number) => number, seconds: number, fps = 60, rides = 0): number[] {
  return Array.from({ length: Math.round(seconds * fps) }, (_, k) => {
    follow(m, target(k / fps), rides, 1 / fps);
    return m.at;
  });
}

for (const fps of [30, 60, 120]) {
  test(`the scene is at its place 0.95 s after a jump of one chapter, and does not pass it, at ${fps} frames a second`, () => {
    for (const [from, to] of [[0.3, 1.3], [2.3, 1.3], [7.3, 8.3]] as const) {
      const m = { at: from, speed: 0 };
      const way = run(m, () => to, 3, fps);
      expect(Math.abs(way[Math.round(0.95 * fps) - 1]! - to)).toBeLessThan(0.02);
      for (const at of way) expect((at - to) * Math.sign(from - to)).toBeGreaterThanOrEqual(0);
      // It comes to rest, so a paused scene can stop drawing.
      expect(m).toEqual({ at: to, speed: 0 });
    }
  });
}

test("a reader who turns back does not send the scene past the place where they stop", () => {
  for (const to of [2.69, 2.7, 2.8]) {
    // The scene is on its way to 3 at a chapter a second when the scroll goes back.
    for (const at of run({ at: 2.69, speed: 1 }, () => to, 3)) expect(at).toBeLessThanOrEqual(to);
  }
});

test("the notches of a wheel do not show in the speed of the scene", () => {
  // Six notches a second, each at once.
  const way = run({ at: 1, speed: 0 }, (t) => 1 + 0.065 * Math.floor(t * 6), 3);
  const speeds = way.slice(1).map((at, k) => (at - way[k]!) * 60);
  // After the start the scene keeps moving, with no stop and no burst between two notches.
  const steady = speeds.slice(60);
  expect(Math.min(...steady)).toBeGreaterThan(0.2);
  expect(Math.max(...steady)).toBeLessThan(0.6);
});

test("the ride keeps its own pace", () => {
  const m = { at: 4.6, speed: 0 };
  let last = m.at;
  for (const at of run(m, () => 5.12, 8, 60, 1)) {
    expect(at - last).toBeLessThanOrEqual(ridePace(last) / 60 + 1e-9);
    last = at;
  }
  expect(m.at).toBe(5.12);
});
