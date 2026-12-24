import * as THREE from "three";

import { CHAPTERS } from "~/story/chapters";
import { opening } from "~/story/opening";
import { arc, type Palette, smoothstep } from "./kit";

const CONNECT = CHAPTERS.findIndex((c) => c.id === "connect");
/** The front runs over this share of the chapter: it leaves as the ghost touches the button. */
const LEAVES = 0.11;
const ARRIVES = 0.45;
/** How far it runs: its deep edge in the air is then past the corners of a 21:9 frame, at the foot of the sky. */
const REACH = 115;
/** Where the sky's foot stands for the front, just behind the far hill, so both change together. */
const SKY_Z = -42;

/**
 * The signal's front: a circle on the ground around the device, which grows from the tap. What it has crossed takes
 * the signal's tones, and what is ahead of it keeps the danger's. All the materials share these uniforms.
 */
const uniforms = {
  uFrontOrigin: { value: new THREE.Vector3(CHAPTERS[CONNECT]!.station - 5, 0, 0) },
  uFrontRadius: { value: 0 },
  /** How much of the change shows behind the front. All of it, except under reduced motion. */
  uFrontShare: { value: 0 },
  /** The strength of the ring itself, and of the colour that each side lays on the ground, the grass and the fence. */
  uFrontRing: { value: 0 },
  uFrontCast: { value: 0 },
  uFrontGlow: { value: new THREE.Color() },
  uFrontLit: { value: new THREE.Color() },
  uFrontCastAhead: { value: new THREE.Color() },
  uFrontCastBehind: { value: new THREE.Color() },
  uFrontTintAhead: { value: new THREE.Color() },
  uFrontTintBehind: { value: new THREE.Color() },
  uFrontFogAhead: { value: new THREE.Color() },
  uFrontFogBehind: { value: new THREE.Color() },
};

/** Sets the front for story position `c`. It only follows the scroll, so it runs back as it ran out. */
export function moveFront(c: number, palette: Palette, still: boolean): void {
  const p = c - CONNECT;
  const t = Math.min(1, Math.max(0, (p - LEAVES) / (ARRIVES - LEAVES)));
  // Slow among the props, where the reader watches it, and faster in the distance, where perspective holds it back.
  const radius = REACH * t ** 2.15;
  // Reduced motion has no ring: the whole world changes at once, by a fade.
  const fade = smoothstep(0.16, 0.5, p);
  // For what has no front of its own (the fill light, the globes): the change comes as the front passes the props.
  arc.signal = still ? fade : smoothstep(5, 17, radius);
  const red = smoothstep(0.6, 1.1, c);
  arc.danger = red * (1 - arc.signal);

  const u = uniforms;
  u.uFrontRadius.value = still || t === 1 ? 1e4 : radius;
  u.uFrontShare.value = still ? fade : t > 0 ? 1 : 0;
  u.uFrontRing.value = still ? 0 : smoothstep(0, 0.04, t) * (1 - smoothstep(0.55, 1, t));
  // The cast belongs to this station only: it comes with the camera and is gone before the next chapter.
  u.uFrontCast.value = smoothstep(-0.35, 0, p) * (1 - smoothstep(0.42, 0.75, p));
  u.uFrontGlow.value.copy(palette.signal);
  u.uFrontLit.value.copy(palette.signalGlow);
  u.uFrontCastAhead.value.copy(palette.danger);
  u.uFrontCastBehind.value.copy(palette.signal);
  u.uFrontTintAhead.value.copy(palette.nightLight).lerp(palette.danger, 0.5 * red);
  u.uFrontTintBehind.value.copy(palette.nightLight).lerp(palette.signal, 0.5);
  u.uFrontFogAhead.value.copy(palette.horizon).lerp(palette.danger, 0.07 * red);
  u.uFrontFogBehind.value.copy(palette.horizon).lerp(palette.signal, 0.07);
  // The opening starts dark: the distance has the colour of the night until its light comes.
  for (const fog of [u.uFrontFogAhead, u.uFrontFogBehind]) fog.value.lerp(palette.sky, 1 - opening.light);

  // The scene's one fog and fill light have no place to compare, so they take the mix of both sides.
  arc.tint.copy(u.uFrontTintAhead.value).lerp(u.uFrontTintBehind.value, arc.signal);
  arc.horizon.copy(u.uFrontFogAhead.value).lerp(u.uFrontFogBehind.value, arc.signal);
}

/** How much of the signal a place on the ground carries, 0..1: the same measure as the shaders use. */
export function reached(x: number, z: number): number {
  const o = uniforms.uFrontOrigin.value;
  return smoothstep(0, 1.5, uniforms.uFrontRadius.value - Math.hypot(x - o.x, z - o.z)) * uniforms.uFrontShare.value;
}

/** The uniforms, and `frontBehind`: 0 ahead of the front, 1 once it has crossed. `soft` is the depth of its edge. */
const COMMON = /* glsl */ `
uniform vec3 uFrontOrigin; uniform float uFrontRadius; uniform float uFrontShare; uniform float uFrontRing; uniform float uFrontCast;
uniform vec3 uFrontGlow; uniform vec3 uFrontLit; uniform vec3 uFrontCastAhead; uniform vec3 uFrontCastBehind;
uniform vec3 uFrontTintAhead; uniform vec3 uFrontTintBehind; uniform vec3 uFrontFogAhead; uniform vec3 uFrontFogBehind;
float frontBehind(float d, float soft) { return smoothstep(0.0, soft, uFrontRadius - d) * uFrontShare; }
// The air of the distance: a deeper edge the farther it is, the same for the fog and the sky, so a hill and the sky over it agree.
float frontBehindAir(float d) { return frontBehind(d, 2.0 + d * 0.3); }
`;

/** What a material does as the front passes. */
export interface FrontParts {
  /** The share of the danger's and the signal's colour that lies on the surface. */
  cast?: number;
  /** Draws the ring. */
  ring?: boolean;
  /** Each instance lights whole as the front meets it, this strong, and fades behind it. */
  flash?: number;
  /** The base colour gives way to the signal's light behind the front. */
  lit?: boolean;
  /** The base colour is multiplied with the air's tint of its side. */
  tint?: boolean;
  /** The tips bend away from the tap as the front passes: for the blades of grass. */
  bend?: boolean;
}

type Patch = THREE.Material["onBeforeCompile"];

/**
 * The props that make a built-in material answer the front. `first` is a patch that the material needs besides, with
 * a name of its own: two materials share a program only when they run the same code.
 */
export function followFront(parts: FrontParts, first?: { name: string; patch: Patch }): { onBeforeCompile: Patch; customProgramCacheKey: () => string } {
  const { cast = 0, ring = false, flash = 0, lit = false, tint = false, bend = false } = parts;
  const n = (v: number) => v.toFixed(3);
  const onBeforeCompile: Patch = (shader, renderer) => {
    first?.patch(shader, renderer);
    Object.assign(shader.uniforms, uniforms, { uFrontFlash: { value: flash } });
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vFrontAt;\n${flash ? "uniform float uFrontFlash; varying float vFrontFlash;" : ""}${COMMON}`)
      .replace("#include <project_vertex>", `${bend ? BEND : ""}#include <project_vertex>`)
      .replace(
        "#include <fog_vertex>",
        `#include <fog_vertex>
        vec4 frontAt = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          frontAt = instanceMatrix * frontAt;
        #endif
        vFrontAt = (modelMatrix * frontAt).xyz;
        ${
          flash
            ? `float frontGone = uFrontRadius - distance(instanceMatrix[3].xz, uFrontOrigin.xz);
        vFrontFlash = uFrontFlash * smoothstep(0.0, 0.5, frontGone) * exp(-max(frontGone, 0.0) * 0.28) * uFrontRing;`
            : ""
        }`,
      );
    let colour = "float frontD = distance(vFrontAt.xz, uFrontOrigin.xz);\n";
    if (lit) colour += "diffuseColor.rgb = mix(diffuseColor.rgb, uFrontLit, frontBehind(frontD, 1.5));\n";
    if (tint) colour += "diffuseColor.rgb *= mix(uFrontTintAhead, uFrontTintBehind, frontBehind(frontD, 3.0));\n";
    let light = "";
    if (cast) light += `totalEmissiveRadiance += diffuseColor.rgb * mix(uFrontCastAhead, uFrontCastBehind, frontBehind(frontD, 1.5)) * uFrontCast * ${n(cast)};\n`;
    // Never thinner than a pixel, so it does not break up at a low angle; a wide pixel gets less of it instead.
    if (ring) light += RING;
    if (flash) light += "totalEmissiveRadiance += uFrontGlow * vFrontFlash;\n";
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vFrontAt;\n${flash ? "varying float vFrontFlash;" : ""}${COMMON}`)
      .replace("#include <map_fragment>", `${colour}#include <map_fragment>`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>\n${light}`)
      // The fog behind the front is not the fog ahead of it.
      .replace(
        "#include <fog_fragment>",
        THREE.ShaderChunk.fog_fragment.replace(/\bfogColor\b/g, "mix(uFrontFogAhead, uFrontFogBehind, frontBehindAir(frontD))"),
      );
  };
  const key = ["front", first?.name, n(cast), ring, flash > 0, lit, tint, bend].join(":");
  return { onBeforeCompile, customProgramCacheKey: () => key };
}

const RING = /* glsl */ `
{
  float px = fwidth(frontD);
  float width = max(0.12, px);
  float off = (frontD - uFrontRadius) / width;
  float wake = uFrontRadius - frontD;
  totalEmissiveRadiance += uFrontGlow * uFrontRing * (exp(-off * off) * (0.12 / width) * 1.25 
    // A short wake lies behind the ring, on the grain of the soil.
    + step(0.0, wake) * exp(-wake * 0.55) * diffuseColor.rgb * 2.2);
}
`;

/** The push of the front in the frame of the blade: its matrix turns it and scales its height. */
const BEND = /* glsl */ `
{
  vec2 away = instanceMatrix[3].xz - uFrontOrigin.xz;
  float d = max(length(away), 0.001);
  float off = (d - uFrontRadius + 0.5) / 1.3;
  float h = length(instanceMatrix[1].xyz);
  float push = exp(-off * off) * uFrontRing * up * up * h;
  vec3 move = vec3(away.x / d, -0.45, away.y / d) * push;
  transformed += vec3(dot(instanceMatrix[0].xyz, move), dot(instanceMatrix[1].xyz, move) / (h * h), dot(instanceMatrix[2].xyz, move));
}
`;

/** For the sky dome, a shader of its own: the colour of its foot, by where each direction meets the far hill. */
export const SKY_FRONT = {
  uniforms,
  glsl: /* glsl */ `${COMMON}
vec3 frontHorizon(vec3 eye, vec3 dir) {
  vec3 at = eye + dir * ((${SKY_Z.toFixed(1)} - eye.z) / min(dir.z, -0.05));
  return mix(uFrontFogAhead, uFrontFogBehind, frontBehindAir(length((at - uFrontOrigin) * vec3(1.0, 0.5, 1.0))));
}
`,
};
