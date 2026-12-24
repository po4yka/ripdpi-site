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
import { Finale } from "./Finale";
import { backOff, finaleShot, shotAt } from "./shots";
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

/** The night is the last shot from the side. From here on the camera rises and turns back along the route. */
const NIGHT = CHAPTERS.length - 2;
const CRANE = { from: NIGHT + 0.55, to: NIGHT + 1.12 };
/** Under reduced motion the camera does not travel: the last view comes by a cut, while no words are on screen. */
const CUT = NIGHT + 0.82;

const lerpShot = (at: number, aspect: number, height: number) => {
  // It holds on the night while the crane takes over (see `Director`).
  const c = Math.min(at, CRANE.from);
  const i = Math.max(0, Math.floor(c));
  const a = shotAt(i, aspect, height);
  const b = shotAt(i + 1, aspect, height);
  const p = c - i;
  // Hold on the station for most of the chapter, with a slow push in; then travel to the next one.
  const t = smoothstep(0.6, 1, p);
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
  const look = useMemo(() => new THREE.Vector3(), []);
  const aim = useMemo(() => new THREE.Vector3(), []);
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
    // A ghost draws the state that its station gave it in the frame before. A scene drawn on demand has no next frame to
    // catch up in, so each step of the scroll, and each new size of the frame, asks for one more.
    if (!animate && (chapter.current !== target || drawn.current !== state.size || !started.current)) state.invalidate();
    drawn.current = state.size;
    chapter.current = animate ? THREE.MathUtils.damp(chapter.current, target, 4, delta) : target;

    // The censor's red holds from the wall to the break; the tap puts the signal in its place.
    const c = chapter.current;
    arc.danger = smoothstep(0.6, 1.1, c) * (1 - smoothstep(3.7, 4.16, c));
    arc.signal = smoothstep(4.16, 4.5, c);
    arc.finale = still ? Number(c >= CUT) : smoothstep(CRANE.from, CRANE.to, c);
    const hue = arc.signal > 0 ? palette.signal : palette.danger;
    const share = Math.max(arc.danger, arc.signal);
    arc.tint.copy(palette.nightLight).lerp(hue, 0.5 * share);
    arc.horizon.copy(palette.horizon).lerp(hue, 0.07 * share);
    fill.current.color.copy(arc.tint);

    const aspect = state.size.width / state.size.height;
    const shot = lerpShot(chapter.current, aspect, state.size.height);
    const cam = state.camera;
    const far = backOff(aspect);
    // The pointer moves the camera a little, and a slow breath keeps the frame alive while the reader stops
    // scrolling. A paused scene keeps the last of both, so the camera does not jump; reduced motion has neither.
    if (animate) drift.current = { px: state.pointer.x * 0.5, py: state.pointer.y * 0.25, sway: Math.sin(clock.current * 0.25) * 0.15 };
    const { px, py, sway } = drift.current;
    // Under reduced motion a frame is drawn only on scroll, so the camera goes straight to its place instead of
    // easing there over frames that never come.
    // The first frame does the same, so a page that opens in mid-story or on a tall screen does not fly in from
    // the grave.
    const settle = animate && started.current;
    started.current = true;
    const ease = (from: number, to: number) => (settle ? THREE.MathUtils.damp(from, to, 3, delta) : to);
    const to = aim.set(shot.x, shot.y + (far - 1) * 1.6, shot.z * far);
    look.set(shot.lookX, shot.lookY + (far - 1) * 0.8, 0);
    const back = arc.finale;
    if (back > 0) {
      // The crane: the place goes straight, and the direction by its angles, so the turn keeps an even pace. In the
      // last chapter it goes on, slowly, along the route.
      const end = finaleShot(aspect, state.size.height);
      const angles = (x: number, y: number, z: number) => [Math.atan2(x, -z), Math.atan2(y, Math.hypot(x, z)), Math.hypot(x, y, z)] as const;
      const a = angles(look.x - to.x, look.y - to.y, look.z - to.z);
      const b = angles(end.lookX - end.x, end.lookY - end.y, end.lookZ - end.z);
      const [yaw, pitch, reach] = [0, 1, 2].map((k) => THREE.MathUtils.lerp(a[k]!, b[k]!, back)) as [number, number, number];
      to.lerp(FINAL.set(end.x, end.y, end.z), back);
      if (!still) to.x -= 1.2 * smoothstep(CRANE.to, CHAPTERS.length, c);
      look.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(reach).add(to);
    }
    // The pointer and the breath move the camera across its view: along x from the side, along z from the end.
    const across = px + sway;
    cam.position.x = ease(cam.position.x, to.x + across * (1 - back));
    cam.position.y = ease(cam.position.y, to.y + py);
    cam.position.z = ease(cam.position.z, to.z - across * back);
    look.x -= px * 0.4 * (1 - back);
    cam.lookAt(look);

    const fog = scene.fog as THREE.Fog | null;
    // Along the route the fog reaches much further, so the lit stations fade one after the other.
    if (fog) fog.near = THREE.MathUtils.lerp(cam.position.z + 4, 26, back);
    if (fog) fog.far = THREE.MathUtils.lerp(cam.position.z + 60, 150, back);
    if (fog) fog.color.copy(arc.horizon);

    // The moonlight comes from the moon of the sky dome, and its shadow box stands over the shot.
    // It follows the shot, not the pointer: a shadow map that slides with every move of the mouse makes its edges crawl.
    moon.current.target.position.set(THREE.MathUtils.lerp(shot.lookX, FOREGROUND, back), 0, 0);
    moon.current.position.copy(moon.current.target.position).addScaledVector(MOON_DIR, 40);
    moon.current.target.updateMatrixWorld();
    // From the end the moon stands beside the ghost, and its light runs along the sheet: more room, or the sheet throws a
    // ragged shadow on itself.
    moon.current.shadow.normalBias = 0.04 + 0.26 * back;
    // The focus stands between the props and the captions behind them, so both stay sharp and only the far sky softens.
    // From the end it stands between the ghost and the first stations, and only the far end of the route softens.
    focus.current?.target?.set(look.x, look.y - 1.5, -3).lerp(FINAL.copy(look).sub(cam.position).setLength(30).add(cam.position), back);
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
      camera={{ position: [1.6, 1.5, 12.5], fov: 42, near: 0.1, far: 200 }}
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
              <Finale />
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
