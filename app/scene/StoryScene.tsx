import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Bloom, DepthOfField, EffectComposer, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { BlendFunction, ToneMappingMode, type BloomEffect, type DepthOfFieldEffect } from "postprocessing";
import { PerformanceMonitor } from "@react-three/drei";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import { CHAPTERS } from "~/story/chapters";
import { chapterPosition, story } from "~/story/progress";
import { Captions } from "./Captions";
import { Bursts } from "./Effects";
import {
  arc,
  BLOOM_FROM,
  ChapterContext,
  ClockContext,
  makeMaterials,
  makePalette,
  MaterialsContext,
  PaletteContext,
  pointer,
  smoothstep,
  useChapter,
  usePalette,
  useSceneTime,
} from "./kit";
import { Cable, Dust, Fence, Grove, Grass, Ground, Hills, Mist, MOON_DIR, Sky } from "./Scenery";
import { blendPose, ride, rideHold, ridePace, ridePose, ridePosition, wantsRide, type Pose } from "./ride";
import { backOff, FOV, shotAt } from "./shots";
import {
  BarrierStation,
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

const lerpShot = (c: number, aspect: number, travel?: number) => {
  const i = Math.min(CHAPTERS.length - 1, Math.max(0, Math.floor(c)));
  const a = shotAt(i, aspect);
  const b = shotAt(i + 1, aspect);
  const p = c - i;
  // Hold on the station for most of the chapter, with a slow push in; then travel to the next one.
  // The last chapter has nowhere to go: it keeps its push in to the end of the page.
  const t = travel ?? (i === CHAPTERS.length - 1 ? 0 : smoothstep(0.6, 1, p));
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

/** A touch device starts one level down: its first seconds must not stutter while the monitor makes up its mind. */
const startLevel = () => (window.matchMedia("(pointer: coarse)").matches ? 1 : 0);

const pose = (): Pose => ({ at: new THREE.Vector3(), look: new THREE.Vector3(), fov: FOV });

/** The side-on pose of a shot. A narrow screen backs off and stands higher. */
function sideOn(shot: ReturnType<typeof lerpShot>, far: number, out: Pose): Pose {
  out.at.set(shot.x, shot.y + (far - 1) * 1.6, shot.z * far);
  out.look.set(shot.lookX, shot.lookY + (far - 1) * 0.8, 0);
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
  const poses = useMemo(() => ({ now: pose(), before: pose(), after: pose(), ride: pose(), aim: new THREE.Vector3() }), []);
  // Whether the camera takes the ride: 1 for a reader who scrolls, 0 for a jump over chapters and under reduced motion.
  const rides = useRef(1);
  const riding = useRef(true);
  const behind = useRef(false);
  const lastPointer = useMemo(() => new THREE.Vector2(), []);
  const started = useRef(false);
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
    // A pause lets the scene finish the scroll that the reader has made: the ride can be a chapter behind it, and to
    // drop the rest would be a cut.
    if (animate) behind.current = true;
    else if (still || Math.abs(target - chapter.current) < 0.002) behind.current = false;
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

    // The censor's red holds from the wall to the break; the tap puts the signal in its place.
    const c = chapter.current;
    arc.danger = smoothstep(0.6, 1.1, c) * (1 - smoothstep(3.7, 4.16, c));
    arc.signal = smoothstep(4.16, 4.5, c);
    const hue = arc.signal > 0 ? palette.signal : palette.danger;
    const share = Math.max(arc.danger, arc.signal);
    arc.tint.copy(palette.nightLight).lerp(hue, 0.5 * share);
    arc.horizon.copy(palette.horizon).lerp(hue, 0.07 * share);
    fill.current.color.copy(arc.tint);

    const aspect = state.size.width / state.size.height;
    const shot = lerpShot(chapter.current, aspect);
    const cam = state.camera as THREE.PerspectiveCamera;
    const far = backOff(aspect);
    const now = sideOn(shot, far, poses.now);
    now.fov = FOV;
    const q = ridePosition(chapter.current);
    const onRide = smoothstep(0, 1, rides.current);
    if (q !== null && onRide > 0) {
      const start = Math.floor(chapter.current - q + 0.5);
      const before = sideOn(lerpShot(start + Math.min(q, 0.999), aspect, 0), far, poses.before);
      const after = sideOn(q < 1 ? lerpShot(start + 1, aspect) : shot, far, poses.after);
      const on = ridePose(q, before, after, aspect, poses.ride);
      blendPose(now, on, onRide);
    }
    // While the camera rides it is on its path to the point: a camera that lags behind it cuts through the glass.
    const hold = onRide * rideHold(chapter.current);
    ride.on = hold;
    // The pointer moves the camera a little, and a slow breath keeps the frame alive while the reader stops
    // scrolling. A paused scene keeps the last of both, so the camera does not jump; reduced motion has neither.
    if (animate) drift.current = { px: state.pointer.x * 0.5, py: state.pointer.y * 0.25, sway: Math.sin(clock.current * 0.25) * 0.15 };
    const free = 1 - hold;
    const [px, py, sway] = [drift.current.px * free, drift.current.py * free, drift.current.sway * free];
    // Under reduced motion a frame is drawn only on scroll, so the camera goes straight to its place instead of
    // easing there over frames that never come.
    // The first frame does the same, so a page that opens in mid-story or on a tall screen does not fly in from
    // the grave.
    const settle = moves && started.current;
    started.current = true;
    const ease = (from: number, to: number) => (settle && free > 0.02 ? THREE.MathUtils.damp(from, to, 3 / free ** 2, dt) : to);
    cam.position.x = ease(cam.position.x, now.at.x + px + sway);
    cam.position.y = ease(cam.position.y, now.at.y + py);
    cam.position.z = ease(cam.position.z, now.at.z);
    // On the ride the look point is near, so what is left of the lag must move it too, or it would swing the view.
    const look = poses.aim.copy(cam.position).sub(now.at).multiplyScalar(hold).add(now.look);
    look.x -= px * 0.4;
    cam.lookAt(look);
    if (cam.fov !== now.fov) {
      cam.fov = now.fov;
      cam.updateProjectionMatrix();
    }

    const fog = scene.fog as THREE.Fog | null;
    if (fog) fog.near = cam.position.z + 4;
    if (fog) fog.far = cam.position.z + 60;
    if (fog) fog.color.copy(arc.horizon);

    // The moonlight comes from the moon of the sky dome, and its shadow box stands over the shot.
    // It follows the shot, not the pointer: a shadow map that slides with every move of the mouse makes its edges crawl.
    moon.current.target.position.set(shot.lookX, 0, 0);
    moon.current.position.copy(moon.current.target.position).addScaledVector(MOON_DIR, 40);
    moon.current.target.updateMatrixWorld();
    // The focus stands between the props and the captions behind them, so both stay sharp and only the far sky softens.
    focus.current?.target?.set(look.x, look.y - 1.5 * free, look.z - 3 * free);
  });

  return (
    <>
      <hemisphereLight args={[palette.nightLight, palette.night, 0.3]} />
      {/* A faint cold fill from the viewer's side, so the faces turned from the moon do not drown. */}
      <directionalLight ref={fill} position={[-6, 5, 20]} color={palette.nightLight} intensity={0.35} />
      <directionalLight
        ref={moon}
        color={palette.nightLight}
        intensity={2.6}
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
 * them (`userData.noCast`), or they are see-through. Text and lines arrive late, so this runs now and then.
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
        mesh.castShadow = !no && !noCast && !m.transparent;
        mesh.receiveShadow = !no && m instanceof THREE.MeshStandardMaterial;
      }
      o.children.forEach((c) => walk(c, no, noCast));
    };
    walk(scene, false, false);
  });
  return null;
}

/** Tells the page once the first frame is on screen, so the page keeps its own heading until then. */
function FirstFrame({ onReady }: { onReady: () => void }) {
  const done = useRef(false);
  useFrame(() => {
    if (done.current) return;
    done.current = true;
    // After this frame is drawn, not during it.
    requestAnimationFrame(onReady);
  });
  return null;
}

function DemandBridge() {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    story.invalidate = invalidate;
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
  onReady: () => void;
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
              <FirstFrame onReady={onReady} />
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
              <Bursts />
              <Captions />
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
                  <DepthOfField ref={focus} target={[0, 0, 0]} worldFocusRange={26} bokehScale={1.6} />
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
