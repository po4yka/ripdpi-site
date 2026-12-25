import { Canvas, useFrame, useThree } from "@react-three/fiber";
import type { DepthOfFieldEffect } from "postprocessing";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import type { TitlePlace } from "~/story/opening";
import { chapterPosition, story } from "~/story/progress";
import { BarrierStation } from "./Barriers";
import { Captions, type TitleText } from "./Captions";
import { Bursts } from "./Effects";
import { Director } from "./Director";
import { ChapterContext, ClockContext, makeMaterials, makePalette, MaterialsContext, PaletteContext } from "./kit";
import { Cable, Dust, Fence, Grove, Grass, Ground, Hills, Mist, Sky } from "./Scenery";
import { Finale } from "./Finale";
import { Post } from "./Post";
import { QUALITY, startLevel } from "./quality";
import { QualityMonitor } from "./QualityMonitor";
import { FOV } from "./shots";
import {
  CheckpointStation,
  ConnectStation,
  NightStation,
  RelayStation,
  RipStation,
  TroubleStation,
  WallStation,
} from "./Stations";
import { WarmUp } from "./warmup";

/** The scene time of the still picture under reduced motion. */
const STILL = 2.9;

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
    // A busy page gets several changes in one call, and only the last one is true now.
    const seen = new IntersectionObserver((changes) => setOnScreen(changes.at(-1)!.isIntersecting));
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
                onScreen && <QualityMonitor onDecline={() => setLevel((l) => Math.min(QUALITY.length - 1, l + 1))} />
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
              <WarmUp title={title} />
              <Post quality={quality} focus={focus} />
            </ClockContext.Provider>
          </ChapterContext.Provider>
        </MaterialsContext.Provider>
      </PaletteContext.Provider>
    </Canvas>
  );
}
