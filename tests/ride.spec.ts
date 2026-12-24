import { expect, test } from "@playwright/test";
import * as THREE from "three";

import { ridePose, ridePosition, wantsRide, type Pose } from "../app/scene/ride";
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
