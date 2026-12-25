import type { RootState } from "@react-three/fiber";
import { createContext, useContext } from "react";
import * as THREE from "three";

import { resolveCssColor } from "~/lib/environment";
import { smoothstep } from "~/story/progress";

/**
 * The scene colours, as roles of the app's night scene (SceneColors in ScenePen.kt). The whole story plays at night:
 * the night and its light tone make every surface, and the signal and the danger colours are the only hues, carried
 * by light sources.
 */
export interface Palette {
  /** Silhouettes: posts, gantry, phone, crow, trees. */
  ink: THREE.Color;
  /** Light surfaces: bricks, packets, the globe, the board text. */
  paper: THREE.Color;
  mid: THREE.Color;
  ground: THREE.Color;
  sky: THREE.Color;
  horizon: THREE.Color;
  sheet: THREE.Color;
  eye: THREE.Color;
  stone: THREE.Color;
  carve: THREE.Color;
  night: THREE.Color;
  nightLight: THREE.Color;
  signal: THREE.Color;
  danger: THREE.Color;
  /** The lights: brighter than `BLOOM_FROM`, so they bloom. */
  signalGlow: THREE.Color;
  dangerGlow: THREE.Color;
}

const css = (v: string) => new THREE.Color(resolveCssColor(v));

/**
 * The bloom takes what is brighter than this in its strongest channel (see `peakBloom` in StoryScene.tsx): the signal,
 * the danger and the moon. The captions are the lightest thing under it.
 */
export const BLOOM_FROM = 1.05;

/** Brightens a colour until its strongest channel reaches `peak`: it blooms and keeps its hue. */
function glow(color: THREE.Color, peak = 1.4): THREE.Color {
  const max = Math.max(color.r, color.g, color.b, 1e-3);
  return color.clone().multiplyScalar(peak / max);
}

export function makePalette(): Palette {
  const night = css("--night");
  const nightLight = css("--night-light");
  const tone = (share: number) => night.clone().lerp(nightLight, share);
  // The app's dark signal and error roles: the light shines in the night whatever the page theme.
  const signal = css("--signal-night");
  const danger = css("--danger-night");
  return {
    ink: tone(0.06),
    paper: tone(0.82),
    mid: css("--muted-foreground"),
    ground: tone(0.1),
    sky: night.clone(),
    // The shares mix in linear light, so a small share is already a clear step: the horizon is a dim glow under a
    // dark sky, not a grey band. The fog takes the same tone.
    horizon: tone(0.03),
    sheet: nightLight.clone(),
    eye: night.clone(),
    stone: tone(0.42),
    carve: tone(0.12),
    night,
    nightLight,
    signal,
    danger,
    signalGlow: glow(signal),
    dangerGlow: glow(danger),
  };
}

/** The materials that most props share, so a scene of many small parts needs few of them. */
export interface Materials {
  /** Iron and silhouettes. */
  ink: THREE.MeshStandardMaterial;
  /** Light surfaces. The moon stands behind them, so they carry a little light of their own, as the ghost does. */
  paper: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
}

export function makeMaterials(palette: Palette): Materials {
  const ink = new THREE.MeshStandardMaterial({ color: palette.ink, roughness: 0.66, metalness: 0.3 });
  moonRim(ink, palette, 0.12);
  return {
    ink,
    paper: new THREE.MeshStandardMaterial({ color: palette.paper, emissive: palette.paper, emissiveIntensity: 0.2, roughness: 0.8 }),
    stone: new THREE.MeshStandardMaterial({ color: palette.stone, emissive: palette.stone, emissiveIntensity: 0.06, roughness: 0.9 }),
  };
}

/** How much of the moonlight is on, for the rims: a uniform that every rim shares. The director sets it. */
export const moonlight = { value: 1 };

/**
 * The moon stands behind the props, so its light wraps their edges. A dark thing against the dark sky shows by this
 * edge: the strength is the share of the moon's tone at the very edge.
 */
export function moonRim(material: THREE.MeshStandardMaterial, palette: Palette, strength: number): void {
  const rim = { value: palette.nightLight.clone().multiplyScalar(strength) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uRim = rim;
    shader.uniforms.uMoonlight = moonlight;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 uRim; uniform float uMoonlight;")
      .replace(
        "#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += uRim * uMoonlight * pow(max(0.0, 1.0 - abs(dot(normal, normalize(vViewPosition)))), 3.0);",
      );
  };
  material.customProgramCacheKey = () => "moon-rim";
}

/**
 * A grey value-noise canvas, tileable: the grain of stone and soil. Used as a colour map (around white, so it only
 * varies the material colour) and as a bump map.
 */
export function noiseTexture(size = 256, cells = 24, seed = 1, contrast = 0.35): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d")!;
  const img = g.createImageData(size, size);
  const octaves = [cells, cells * 2, cells * 4, cells * 8];
  const data = img.data;
  // The lattice repeats after `n` cells, so its values are made once, not for every pixel.
  const layers = octaves.map((n, o) => {
    const lattice = new Float64Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) lattice[j * n + i] = hash(seed * 977 + o * 131 + i * 57.3 + j * 311.7);
    const cell = new Uint16Array(size);
    const share = new Float64Array(size);
    for (let x = 0; x < size; x++) {
      const f = (x / size) * n;
      cell[x] = Math.floor(f);
      share[x] = smoothstep(0, 1, f - cell[x]!);
    }
    /** One line of the lattice, drawn out to the width of the canvas. */
    const line = (j: number, out: Float64Array) => {
      const row = (j % n) * n;
      for (let x = 0; x < size; x++) {
        const from = lattice[row + cell[x]!]!;
        out[x] = from + (lattice[row + ((cell[x]! + 1) % n)]! - from) * share[x]!;
      }
    };
    return { cell, share, line, above: new Float64Array(size), below: new Float64Array(size), amp: 0.5 / 2 ** o };
  });
  const sum = new Float64Array(size);
  for (let y = 0; y < size; y++) {
    sum.fill(0);
    for (const { cell, share, line, above, below, amp } of layers) {
      // The canvas and its lattice are square, so a row has the same cell and share as the column of the same number.
      const j = cell[y]!;
      if (y === 0 || cell[y - 1] !== j) {
        line(j, above);
        line(j + 1, below);
      }
      const w = share[y]!;
      for (let x = 0; x < size; x++) sum[x] = sum[x]! + (above[x]! + (below[x]! - above[x]!) * w) * amp;
    }
    for (let x = 0; x < size; x++) {
      const k = (y * size + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = Math.round(255 * (1 - contrast + contrast * sum[x]! * 1.07));
      data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A soft round falloff, white to clear: halos of the moon and the ghosts. */
export function radialTexture(): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  // It reaches zero without a corner: a straight fall shows its edge as a ring around the light.
  for (let i = 0; i <= 10; i++) grad.addColorStop(i / 10, `rgba(255,255,255,${(0.9 * (1 - i / 10) ** 2.4).toFixed(3)})`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/**
 * The seconds since a moment of the scene's clock, up to ten: long over is all the same. A moment that never came, and
 * one in the future, are long over too. The clock goes back when reduced motion comes on, and the ages of what
 * happened before that must not turn negative.
 */
export function since(now: number, moment: number): number {
  const age = now - moment;
  return age >= 0 && age < 10 ? age : 10;
}

export const PaletteContext = createContext<Palette | null>(null);

export function usePalette(): Palette {
  const palette = useContext(PaletteContext);
  if (!palette) throw new Error("usePalette outside the story scene");
  return palette;
}

export const MaterialsContext = createContext<Materials | null>(null);

export function useMaterials(): Materials {
  const materials = useContext(MaterialsContext);
  if (!materials) throw new Error("useMaterials outside the story scene");
  return materials;
}

/** The smoothed story position in chapter units, shared by every station. */
export const ChapterContext = createContext<{ current: number }>({ current: 0 });
export const useChapter = () => useContext(ChapterContext);

/** Elapsed scene time that stops under reduced motion, so idle motion (bob, blink, hem) freezes. */
export const ClockContext = createContext<{ current: number }>({ current: 0 });
export const useSceneTime = () => useContext(ClockContext);

export { smoothstep } from "~/story/progress";

/** Progress through `chapter`, from 0 when it starts to 1 when it ends. */
export function local(c: number, chapter: number): number {
  return Math.min(1, Math.max(0, c - chapter));
}

/** Deterministic randomness, so the diorama is the same on every load. */
export function hash(n: number): number {
  const s = Math.sin(n * 127.1) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * The reader's pointer, for the props that answer it. `idle` counts the seconds since it last moved: a pointer at
 * rest, or a touch screen nobody touched, must not hold a prop's attention. Under reduced motion it never moves.
 */
export const pointer = { idle: Infinity };

const projected = new THREE.Vector3();

/** From a place in the world to the pointer, on screen: y up, the screen 2 high, x in the same unit. */
export function toPointer(state: RootState, world: THREE.Vector3, out: THREE.Vector2): THREE.Vector2 {
  projected.copy(world).project(state.camera);
  return out.set(((state.pointer.x - projected.x) * state.size.width) / state.size.height, state.pointer.y - projected.y);
}

/**
 * The light of the story, set for every frame by `moveFront` (front.ts): none at the grave, the danger red from the
 * wall to the tap, the signal from the tap on. `tint` colours the fill light; `horizon` the fog. The large things of
 * the landscape follow the front itself, place by place. `finale` is how far the camera has risen
 * and turned back along the route at the end; the director sets it.
 */
export const arc = { danger: 0, signal: 0, finale: 0, tint: new THREE.Color(), horizon: new THREE.Color() };
