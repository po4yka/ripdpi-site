import { useFrame, useThree } from "@react-three/fiber";
import type { DepthOfFieldEffect } from "postprocessing";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { CHAPTERS } from "~/story/chapters";
import { opening } from "~/story/opening";
import { chapterPosition, story } from "~/story/progress";
import { moveFront } from "./front";
import { arc, moonlight, pointer, smoothstep, useChapter, usePalette, useSceneTime } from "./kit";
import { blendPose, follow, ride, rideHold, ridePose, ridePosition, wantsRide, type Pose } from "./ride";
import { MOON_DIR } from "./Scenery";
import { cameraAt, dolly, finaleShot, FOV, shotAt, travelAt } from "./shots";

/** The reach of the focus, how near the camera the phone of the last chapters stands, and how far back the captions do. */
export const FOCUS_RANGE = 26;
const PHONE_NEAR = 8;
const CAPTION_BACK = 4.5;

/** The night is the last shot from the side. From here on the camera rises and turns back along the route. */
const NIGHT = CHAPTERS.length - 2;
const CRANE = { from: NIGHT + 0.55, to: NIGHT + 1.12 };
/** Under reduced motion the camera does not travel: the last view comes by a cut, while no words are on screen. */
const CUT = NIGHT + 0.82;

const lerpShot = (at: number, aspect: number, height: number, travel?: number) => {
  // It holds on the night while the crane takes over (see `Director`).
  const c = Math.min(at, CRANE.from);
  const i = Math.max(0, Math.floor(c));
  const a = shotAt(i, aspect, height);
  const b = shotAt(i + 1, aspect, height);
  const p = c - i;
  // Hold on the station for most of the chapter, with a slow push in; then travel to the next one.
  const t = travel ?? smoothstep(0.6, 1, p);
  const push = 1 - 0.1 * smoothstep(0, 0.6, p) * (1 - t);
  const mix = (k: "x" | "y" | "z" | "lookX" | "lookY") => a[k] + (b[k] - a[k]) * t;
  return { x: mix("x"), y: mix("y"), z: mix("z") * push, lookX: mix("lookX"), lookY: mix("lookY") };
};

const FINAL = new THREE.Vector3();
/** The middle of the moon's shadows in the last shot: the ghost, its tree and the relay behind them. */
const FOREGROUND = 116;

/** The strength of the moonlight, of the fill from the viewer's side and of the sky. */
const MOON = 2.6;
const FILL = 0.35;
const SKY = 0.3;

/** The longest step of time that one frame may take, in seconds: a frame that comes late must not make the scene leap. */
const MAX_STEP = 0.05;
/** How fast the camera follows the pointer and the breath, and how fast it follows the moves within a chapter. */
const DRIFT = 3;
const DOLLY = 10;

const pose = (): Pose => ({ at: new THREE.Vector3(), look: new THREE.Vector3(), fov: FOV });

/** The side-on pose of a shot. */
function sideOn(shot: ReturnType<typeof lerpShot>, aspect: number, out: Pose): Pose {
  const at = cameraAt(shot, aspect);
  out.at.set(at.x, at.y, at.z);
  out.look.set(at.lookX, at.lookY, 0);
  return out;
}

export function Director({
  animate,
  still,
  focus,
  shadowMap,
}: {
  animate: boolean;
  still: boolean;
  focus: { current: DepthOfFieldEffect | null };
  shadowMap: number;
}) {
  const palette = usePalette();
  const chapter = useChapter();
  const clock = useSceneTime();
  const scene = useThree((s) => s.scene);
  const moon = useRef<THREE.DirectionalLight>(null!);
  const fill = useRef<THREE.DirectionalLight>(null!);
  const sky = useRef<THREE.HemisphereLight>(null!);
  const poses = useMemo(() => ({ now: pose(), before: pose(), after: pose(), ride: pose(), aim: new THREE.Vector3() }), []);
  // Whether the camera takes the ride: 1 for a reader who scrolls, 0 for a jump over chapters and under reduced motion.
  const rides = useRef(1);
  const riding = useRef(true);
  const behind = useRef(false);
  const lastPointer = useMemo(() => new THREE.Vector2(), []);
  const started = useRef(false);
  const speed = useRef(0);
  const drawn = useRef<{ width: number; height: number } | null>(null);
  const drift = useRef({ px: 0, py: 0, sway: 0 });

  useEffect(() => {
    scene.add(moon.current.target);
  }, [scene]);

  // three.js keeps the shadow map it first made, so a new size needs the old map gone.
  useEffect(() => {
    const shadow = moon.current.shadow;
    shadow.mapSize.set(shadowMap, shadowMap);
    shadow.map?.dispose();
    shadow.map = null;
  }, [shadowMap]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, MAX_STEP);
    if (animate) clock.current += dt;
    if (animate) pointer.idle = lastPointer.equals(state.pointer) ? pointer.idle + dt : 0;
    lastPointer.copy(state.pointer);
    const target = chapterPosition(story.progress);
    // A new size of the frame moves the camera and the ghosts, and a scene drawn on demand must catch up with it.
    if (!animate && drawn.current !== state.size) state.invalidate();
    drawn.current = state.size;
    // A pause lets the scene finish the scroll that the reader has made: the ride can be a chapter behind it, and to
    // drop the rest would be a cut.
    if (animate) behind.current = true;
    else if (still) behind.current = false;
    // Off screen the scene stood still while the reader went on: it comes back in its place, not on the way to it.
    if (story.cut) {
      chapter.current = target;
      started.current = false;
      story.cut = false;
    }
    const moves = animate || behind.current;
    if (moves && !animate) state.invalidate();
    riding.current = !still && wantsRide(chapter.current, target, riding.current);
    const wants = riding.current ? 1 : 0;
    // On the way the choice changes slowly, so the camera goes over from one path to the other without a cut.
    rides.current = moves && ridePosition(chapter.current) !== null ? THREE.MathUtils.clamp(wants, rides.current - dt, rides.current + dt) : wants;
    // Under reduced motion a frame is drawn only on scroll, so the scene goes straight to its place instead of easing
    // there over frames that never come.
    // The first frame does the same, so a page that opens in mid-story or on a tall screen does not fly in from
    // the grave.
    const settle = moves && started.current;
    started.current = true;
    const motion = { at: chapter.current, speed: speed.current };
    if (settle) follow(motion, target, rides.current, dt);
    else Object.assign(motion, { at: target, speed: 0 });
    chapter.current = motion.at;
    speed.current = motion.speed;
    // The page's words go with this frame, as the captions in the scene do.
    story.shown = chapter.current;
    story.onFrame?.(story.shown);

    // The censor's red holds from the wall to the tap; the front of the signal then runs over it.
    const c = chapter.current;
    moveFront(c, palette, still);
    arc.finale = still ? Number(c >= CUT) : smoothstep(CRANE.from, CRANE.to, c);
    fill.current.color.copy(arc.tint);

    // The opening brings the light up from the dark.
    const light = opening.light;
    moonlight.value = light;
    moon.current.intensity = MOON * light;
    fill.current.intensity = FILL * light;
    sky.current.intensity = SKY * light;

    const aspect = state.size.width / state.size.height;
    const { height } = state.size;
    const shot = lerpShot(c, aspect, height);
    const cam = state.camera as THREE.PerspectiveCamera;
    const now = sideOn(shot, aspect, poses.now);
    now.fov = FOV;
    const q = ridePosition(c);
    const onRide = smoothstep(0, 1, rides.current);
    if (q !== null && onRide > 0) {
      const start = Math.floor(c - q + 0.5);
      const before = sideOn(lerpShot(start + Math.min(q, 0.999), aspect, height, 0), aspect, poses.before);
      const after = sideOn(q < 1 ? lerpShot(start + 1, aspect, height) : shot, aspect, poses.after);
      const on = ridePose(q, before, after, aspect, poses.ride);
      blendPose(now, on, onRide);
    }
    // On the ride the pointer does not move the camera: away from its path it cuts through the glass.
    const hold = onRide * rideHold(c);
    ride.on = hold;
    // The pointer moves the camera a little, and a slow breath keeps the frame alive while the reader stops
    // scrolling. A paused scene keeps the last of both, so the camera does not jump; reduced motion has neither.
    // They have a slow ease of their own; the way along the story has only that of `follow`.
    if (animate) {
      const d = drift.current;
      const ease = (from: number, to: number) => THREE.MathUtils.damp(from, to * opening.drift, DRIFT, dt);
      d.px = ease(d.px, state.pointer.x * 0.5);
      d.py = ease(d.py, state.pointer.y * 0.25);
      d.sway = ease(d.sway, Math.sin(clock.current * 0.25) * 0.15);
    }
    const free = 1 - hold;
    const [px, py, sway] = [drift.current.px * free, drift.current.py * free, drift.current.sway * free];
    // The still picture of a chapter keeps to one place, so the camera does not follow the action there. No chapter
    // travels during the ride (see `travelAt`). The action moves on in short hops, so the camera eases after them.
    const travel = still ? 0 : travelAt(c, aspect);
    dolly.x = settle ? THREE.MathUtils.damp(dolly.x, travel, DOLLY, dt) : travel;
    now.at.x += dolly.x;
    now.look.x += dolly.x;
    const to = now.at;
    const back = arc.finale;
    if (back > 0) {
      // The crane: the place goes straight, and the direction by its angles, so the turn keeps an even pace. In the
      // last chapter it goes on, slowly, along the route.
      const end = finaleShot(aspect, state.size.height);
      const angles = (x: number, y: number, z: number) => [Math.atan2(x, -z), Math.atan2(y, Math.hypot(x, z)), Math.hypot(x, y, z)] as const;
      const a = angles(now.look.x - to.x, now.look.y - to.y, now.look.z - to.z);
      const b = angles(end.lookX - end.x, end.lookY - end.y, end.lookZ - end.z);
      const [yaw, pitch, reach] = [0, 1, 2].map((k) => THREE.MathUtils.lerp(a[k]!, b[k]!, back)) as [number, number, number];
      to.lerp(FINAL.set(end.x, end.y, end.z), back);
      if (!still) to.x -= 1.2 * smoothstep(CRANE.to, CHAPTERS.length, c);
      now.look.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(reach).add(to);
    }
    // The pointer and the breath move the camera across its view: along x from the side, along z from the end.
    const across = px + sway;
    cam.position.set(to.x + across * (1 - back), to.y + py, to.z - across * back);
    // The camera eases after the hops of a chapter, so a paused scene has caught up only when that is done too.
    if (!animate && c === target && Math.abs(dolly.x - travel) < 0.01) behind.current = false;
    // On the ride the look point is near, so what the pointer still moves must move it too, or it would swing the view.
    const look = poses.aim.copy(cam.position).sub(to).multiplyScalar(hold).add(now.look);
    look.x -= px * 0.4 * (1 - back);
    cam.lookAt(look);
    if (cam.fov !== now.fov) {
      cam.fov = now.fov;
      cam.updateProjectionMatrix();
    }

    const fog = scene.fog as THREE.Fog | null;
    // Along the route the fog reaches much further, so the lit stations fade one after the other.
    if (fog) fog.near = THREE.MathUtils.lerp(cam.position.z + 4, 26, back);
    if (fog) fog.far = THREE.MathUtils.lerp(cam.position.z + 60, 150, back);
    if (fog) fog.color.copy(arc.horizon);

    // The moonlight comes from the moon of the sky dome, and its shadow box stands over the shot.
    // It follows the shot, not the pointer: a shadow map that slides with every move of the mouse makes its edges crawl.
    moon.current.target.position.set(THREE.MathUtils.lerp(shot.lookX + dolly.x, FOREGROUND, back), 0, 0);
    moon.current.position.copy(moon.current.target.position).addScaledVector(MOON_DIR, 40);
    moon.current.target.updateMatrixWorld();
    // From the end the moon stands beside the ghost, and its light runs along the sheet: more room, or the sheet throws a
    // ragged shadow on itself.
    moon.current.shadow.normalBias = 0.04 + 0.26 * back;
    // The focus stands between the props and the captions behind them, so both stay sharp and only the far sky softens.
    // In the last two chapters a phone stands near the camera (HERO in Stations.tsx): the focus comes forward to the
    // middle between it and the caption, and reaches as far as both, however far this screen makes the camera back off.
    const hero = smoothstep(6.8, 7.2, c) * (1 - smoothstep(0, 0.35, back));
    const reach = (cam.position.z - PHONE_NEAR + CAPTION_BACK) / 2;
    const focal = focus.current?.target;
    focal?.set(look.x, look.y - 1.5 * free, THREE.MathUtils.lerp(look.z - 3 * free, reach - CAPTION_BACK, hero));
    if (focus.current) focus.current.cocMaterial.worldFocusRange = THREE.MathUtils.lerp(FOCUS_RANGE, Math.max(FOCUS_RANGE, reach * 2.6), hero);
    // From the end it stands between the ghost and the first stations, and only the far end of the route softens.
    focal?.lerp(FINAL.copy(look).sub(cam.position).setLength(30).add(cam.position), back);
  });

  return (
    <>
      <hemisphereLight ref={sky} args={[palette.nightLight, palette.night, SKY]} />
      {/* A faint cold fill from the viewer's side, so the faces turned from the moon do not drown. */}
      <directionalLight ref={fill} position={[-6, 5, 20]} color={palette.nightLight} intensity={FILL} />
      <directionalLight
        ref={moon}
        color={palette.nightLight}
        intensity={MOON}
        castShadow
        shadow-bias={-0.0004}
        shadow-normalBias={0.04}
        shadow-camera-left={-22}
        shadow-camera-right={22}
        shadow-camera-top={16}
        shadow-camera-bottom={-16}
        shadow-camera-near={1}
        shadow-camera-far={90}
      />
    </>
  );
}
