import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, DepthOfField, EffectComposer, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { BlendFunction, ToneMappingMode, type BloomEffect, type DepthOfFieldEffect } from "postprocessing";
import { PerformanceMonitor } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import { CHAPTERS } from "~/story/chapters";
import { opening, type TitlePlace } from "~/story/opening";
import { chapterPosition, story } from "~/story/progress";
import { BarrierStation } from "./Barriers";
import { Captions, type TitleText } from "./Captions";
import { Bursts } from "./Effects";
import { moveFront } from "./front";
import {
  arc,
  BLOOM_FROM,
  ChapterContext,
  ClockContext,
  makeMaterials,
  makePalette,
  MaterialsContext,
  moonlight,
  PaletteContext,
  pointer,
  smoothstep,
  useChapter,
  usePalette,
  useSceneTime,
} from "./kit";
import { Cable, Dust, Fence, Grove, Grass, Ground, Hills, Mist, MOON_DIR, Sky } from "./Scenery";
import { Finale } from "./Finale";
import { blendPose, ride, rideHold, ridePace, ridePose, ridePosition, wantsRide, type Pose } from "./ride";
import { cameraAt, dolly, finaleShot, FOV, shotAt, travelAt } from "./shots";
import {
  CheckpointStation,
  ConnectStation,
  NightStation,
  RelayStation,
  RipStation,
  TroubleStation,
  WallStation,
} from "./Stations";

/** The scene time of the still picture under reduced motion. */
const STILL = 2.9;

/** The reach of the focus, how near the camera the phone of the last chapters stands, and how far back the captions do. */
const FOCUS_RANGE = 26;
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

/**
 * What the renderer spends, from the full picture down. The scene steps down one level each time the frame rate
 * stays low, and never back up, so the picture does not flicker between levels.
 */
const QUALITY = [
  { dpr: 1.5, samples: 2, depthOfField: true, shadowMap: 2048 },
  { dpr: 1.5, samples: 2, depthOfField: false, shadowMap: 2048 },
  { dpr: 1.25, samples: 0, depthOfField: false, shadowMap: 1024 },
] as const;

/**
 * Makes the bloom judge a colour by its strongest channel. Its own measure is the luminance, in which a pure red is
 * a fifth of a white: at that measure no threshold lets the danger glow and keeps the captions still.
 */
function peakBloom(bloom: BloomEffect | null): void {
  if (!bloom) return;
  const material = bloom.luminanceMaterial;
  material.fragmentShader = `
    uniform sampler2D inputBuffer; uniform float threshold; uniform float smoothing; varying vec2 vUv;
    void main() {
      vec4 texel = texture2D(inputBuffer, vUv);
      float peak = max(texel.r, max(texel.g, texel.b));
      gl_FragColor = texel * smoothstep(threshold, threshold + smoothing, peak);
    }`;
  material.needsUpdate = true;
}

const FINAL = new THREE.Vector3();
/** The middle of the moon's shadows in the last shot: the ghost, its tree and the relay behind them. */
const FOREGROUND = 116;

/** A touch device starts one level down: its first seconds must not stutter while the monitor makes up its mind. */
const startLevel = () => (window.matchMedia("(pointer: coarse)").matches ? 1 : 0);

/** The strength of the moonlight, of the fill from the viewer's side and of the sky. */
const MOON = 2.6;
const FILL = 0.35;
const SKY = 0.3;

const pose = (): Pose => ({ at: new THREE.Vector3(), look: new THREE.Vector3(), fov: FOV });

/** The side-on pose of a shot. */
function sideOn(shot: ReturnType<typeof lerpShot>, aspect: number, out: Pose): Pose {
  const at = cameraAt(shot, aspect);
  out.at.set(at.x, at.y, at.z);
  out.look.set(at.lookX, at.lookY, 0);
  return out;
}

function Director({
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
    if (animate) clock.current += delta;
    if (animate) pointer.idle = lastPointer.equals(state.pointer) ? pointer.idle + delta : 0;
    lastPointer.copy(state.pointer);
    const target = chapterPosition(story.progress);
    // A new size of the frame moves the camera and the ghosts, and a scene drawn on demand must catch up with it.
    if (!animate && drawn.current !== state.size) state.invalidate();
    drawn.current = state.size;
    // A pause lets the scene finish the scroll that the reader has made: the ride can be a chapter behind it, and to
    // drop the rest would be a cut.
    if (animate) behind.current = true;
    else if (still) behind.current = false;
    const moves = animate || behind.current;
    if (moves && !animate) state.invalidate();
    const dt = animate ? delta : Math.min(delta, 0.05);
    riding.current = !still && wantsRide(chapter.current, target, riding.current);
    const wants = riding.current ? 1 : 0;
    // On the way the choice changes slowly, so the camera goes over from one path to the other without a cut.
    rides.current = moves && ridePosition(chapter.current) !== null ? THREE.MathUtils.clamp(wants, rides.current - dt, rides.current + dt) : wants;
    if (moves) {
      const pace = (ridePace(chapter.current) + (1 - rides.current) * 20) * dt;
      chapter.current += THREE.MathUtils.clamp(THREE.MathUtils.damp(chapter.current, target, 4, dt) - chapter.current, -pace, pace);
    } else chapter.current = target;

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
    // While the camera rides it is on its path to the point: a camera that lags behind it cuts through the glass.
    const hold = onRide * rideHold(c);
    ride.on = hold;
    // The pointer moves the camera a little, and a slow breath keeps the frame alive while the reader stops
    // scrolling. A paused scene keeps the last of both, so the camera does not jump; reduced motion has neither.
    if (animate) drift.current = { px: state.pointer.x * 0.5, py: state.pointer.y * 0.25, sway: Math.sin(clock.current * 0.25) * 0.15 };
    const free = 1 - hold;
    const loose = free * opening.drift;
    const [px, py, sway] = [drift.current.px * loose, drift.current.py * loose, drift.current.sway * loose];
    // Under reduced motion a frame is drawn only on scroll, so the camera goes straight to its place instead of
    // easing there over frames that never come.
    // The first frame does the same, so a page that opens in mid-story or on a tall screen does not fly in from
    // the grave.
    const settle = moves && started.current;
    started.current = true;
    const ease = (from: number, to: number) => (settle && free > 0.02 ? THREE.MathUtils.damp(from, to, 3 / free ** 2, dt) : to);
    // The still picture of a chapter keeps to one place, so the camera does not follow the action there. No chapter
    // travels during the ride (see `travelAt`).
    const travel = still ? 0 : travelAt(c, aspect);
    dolly.x = ease(dolly.x, travel);
    now.at.x += travel;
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
    cam.position.x = ease(cam.position.x, to.x + across * (1 - back));
    cam.position.y = ease(cam.position.y, to.y + py);
    cam.position.z = ease(cam.position.z, to.z - across * back);
    // The camera eases more slowly than the story, so a paused scene has caught up only when the camera is there too.
    if (!animate && Math.abs(target - c) < 0.002 && Math.abs(dolly.x - travel) < 0.01 && Math.hypot(cam.position.x - to.x - across * (1 - back), cam.position.y - to.y - py, cam.position.z - to.z + across * back) < 0.01)
      behind.current = false;
    // On the ride the look point is near, so what is left of the lag must move it too, or it would swing the view.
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

/**
 * Meshes cast and take the moon's shadows unless they or a parent opt out (`userData.noShadow`), they only take
 * them (`userData.noCast`), or they are see-through (and their material does not say that they still cast: `userData.casts`). Text and lines arrive late, so this runs now and then.
 */
function ShadowRig() {
  const scene = useThree((s) => s.scene);
  const frames = useRef(0);
  useFrame(() => {
    if (frames.current++ % 30 !== 0) return;
    const walk = (o: THREE.Object3D, off: boolean, flat: boolean) => {
      const no = off || !!o.userData.noShadow;
      const noCast = flat || !!o.userData.noCast;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !("isLineSegments2" in mesh)) {
        const m = mesh.material as THREE.Material;
        mesh.castShadow = !no && !noCast && (!m.transparent || !!m.userData.casts);
        mesh.receiveShadow = !no && m instanceof THREE.MeshStandardMaterial;
      }
      o.children.forEach((c) => walk(c, no, noCast));
    };
    walk(scene, false, false);
  });
  return null;
}

/** Where the first caption stands on screen, from its real place in front of the camera. */
function titlePlace(title: TitleText, camera: THREE.Camera, { width, height }: { width: number; height: number }): TitlePlace {
  title.updateWorldMatrix(true, false);
  const toClip = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(title.matrixWorld);
  const [left, , , top] = title.textRenderInfo.blockBounds;
  const column = (x: number, y: number, w: number) => {
    const p = new THREE.Vector4(x, y, 0, w).applyMatrix4(toClip);
    return [((p.x + p.w) * width) / 2, ((p.w - p.y) * height) / 2, p.w] as const;
  };
  return [column(left, top, 1), column(title.fontSize, 0, 0), column(0, -title.fontSize, 0)];
}

/**
 * Tells the page once a frame with the letters of the title is on screen, and where the title stands in it, so the
 * page keeps its own heading until then.
 */
function FirstFrame({ title, onReady }: { title: { current: TitleText | null }; onReady: (place: TitlePlace) => void }) {
  const done = useRef(false);
  useFrame(({ camera, size }) => {
    if (done.current || !title.current) return;
    done.current = true;
    // After this frame is drawn, not during it.
    requestAnimationFrame(() => title.current && onReady(titlePlace(title.current, camera, size)));
  });
  return null;
}

function DemandBridge() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    // Three frames: a ghost draws before its station moves it, so it follows in the second, and it leans the way it
    // went until the third. The plain call sets the count to one, and the other adds two: the count never piles up.
    story.invalidate = () => {
      invalidate();
      invalidate(2);
    };
    // The first ones settle a scene that was paused on the move.
    story.invalidate();
    return () => {
      story.invalidate = undefined;
    };
  }, [invalidate]);
  return null;
}

interface StorySceneProps {
  /** False while the scene draws only on scroll: under reduced motion, or when the reader paused it. */
  animate: boolean;
  /** Reduced motion: the clock stands at the still picture. A pause keeps the clock where it stopped. */
  still: boolean;
  onReady: (title: TitlePlace) => void;
  onLost: () => void;
}

export default function StoryScene({ animate, still, onReady, onLost }: StorySceneProps) {
  const palette = useMemo(() => makePalette(), []);
  const materials = useMemo(() => makeMaterials(palette), [palette]);
  const chapter = useRef(chapterPosition(story.progress));
  // Under reduced motion the time stands still, so it stands at a moment that tells the story: a packet stopped
  // at the wall, ghosts on both sides of it, every eye open.
  const clock = useRef(still ? STILL : 0);
  useEffect(() => {
    if (still) clock.current = STILL;
  }, [still]);
  const focus = useRef<DepthOfFieldEffect | null>(null);
  const title = useRef<TitleText | null>(null);
  const [level, setLevel] = useState(startLevel);
  const quality = QUALITY[level]!;
  // Under the story the scene scrolls away, and a scene nobody sees must not keep the GPU busy.
  const canvas = useRef<HTMLCanvasElement>(null);
  const [onScreen, setOnScreen] = useState(true);
  useEffect(() => {
    const seen = new IntersectionObserver(([e]) => setOnScreen(e!.isIntersecting));
    seen.observe(canvas.current!);
    return () => seen.disconnect();
  }, []);
  // The captions are in the scene, so a scene that lost its context leaves no words: the page takes them back.
  useEffect(() => {
    const el = canvas.current!;
    el.addEventListener("webglcontextlost", onLost);
    return () => el.removeEventListener("webglcontextlost", onLost);
  }, [onLost]);

  return (
    <Canvas
      ref={canvas}
      flat
      shadows="percentage"
      camera={{ position: [1.6, 1.5, 12.5], fov: FOV, near: 0.1, far: 200 }}
      dpr={[1, quality.dpr]}
      frameloop={!onScreen ? "never" : animate ? "always" : "demand"}
      gl={{ antialias: false, powerPreference: "high-performance" }}
    >
      <color attach="background" args={[palette.sky]} />
      <fog attach="fog" args={[palette.horizon, 20, 70]} />
      <PaletteContext.Provider value={palette}>
        <MaterialsContext.Provider value={materials}>
          <ChapterContext.Provider value={chapter}>
            <ClockContext.Provider value={clock}>
              {/* Drawing on demand has no frame rate to judge, so only the running scene is watched. It goes away while
                  the scene is off screen: the gap would count as one slow sample. */}
              {animate ? (
                onScreen && <PerformanceMonitor onDecline={() => setLevel((l) => Math.min(QUALITY.length - 1, l + 1))} />
              ) : (
                <DemandBridge />
              )}
              <FirstFrame title={title} onReady={onReady} />
              <Director animate={animate} still={still} focus={focus} shadowMap={quality.shadowMap} />
              <ShadowRig />
              <Sky />
              <Ground />
              <Grass />
              <Fence />
              <Grove />
              <Hills />
              <Dust />
              <Mist />
              <Cable />
              <Finale />
              <Bursts />
              <Captions onTitle={(text) => void (title.current = text)} />
              <RipStation />
              <WallStation />
              <CheckpointStation />
              <TroubleStation />
              <ConnectStation />
              <BarrierStation />
              <RelayStation />
              <NightStation />
              {/* A new composer for each level: one that loses its depth of field keeps a multisampled buffer whose depth
                  format no longer agrees with the rest, and WebGL then refuses every frame. */}
              <EffectComposer key={level} multisampling={quality.samples}>
                {quality.depthOfField ? (
                  <DepthOfField ref={focus} target={[0, 0, 0]} worldFocusRange={FOCUS_RANGE} bokehScale={1.6} />
                ) : (
                  <></>
                )}
                <Bloom ref={peakBloom} intensity={0.9} luminanceThreshold={BLOOM_FROM} luminanceSmoothing={0.2} mipmapBlur />
                {/* Neutral keeps the hue of the tokens. ACES turns the danger red to orange and the signal to white. */}
                <ToneMapping mode={ToneMappingMode.NEUTRAL} />
                <Vignette offset={0.28} darkness={0.55} />
                <Noise blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.06} />
              </EffectComposer>
            </ClockContext.Provider>
          </ChapterContext.Provider>
        </MaterialsContext.Provider>
      </PaletteContext.Provider>
    </Canvas>
  );
}
