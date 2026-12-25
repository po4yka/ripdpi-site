import { Bloom, DepthOfField, EffectComposer, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { useFrame } from "@react-three/fiber";
import {
  BlendFunction,
  DepthOfFieldEffect,
  EffectPass,
  ToneMappingMode,
  type BloomEffect,
  type Effect,
  type EffectComposer as EffectComposerImpl,
} from "postprocessing";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { Camera, Light, Material, Mesh, Object3D, Scene, ShaderMaterial, Texture, WebGLRenderer, WebGLRenderTarget } from "three";

import { FOCUS_RANGE } from "./Director";
import { BLOOM_FROM } from "./kit";
import type { Quality } from "./quality";

/** How many frames the scene draws before it makes anything ready for the next level: its start has enough to do. */
const WARM_AFTER = 90;

/** The time for each material that is drawn ahead (see `Rehearsal`), in milliseconds: at 60 Hz, one in every third frame. */
const REHEARSE_MS = 50;

/** The layer of the object that is drawn ahead (see `Rehearsal`). No other object uses it. */
const LAYER = 31;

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

/** The passes of the depth of field that gather samples. The library keeps them out of its types. */
type BokehPasses = Record<
  "bokehFarBasePass" | "bokehFarFillPass" | "bokehNearBasePass" | "bokehNearFillPass",
  { fullscreenMaterial: ShaderMaterial }
>;

/**
 * Makes the depth of field gather 8 samples for each pixel. Its own shaders take 64 for the blur and 16 for the
 * highlights, but at our bokeh scale the blur is at most 1.6 pixels wide, so the rest read the same texels again. The 8
 * are every second one of the library's 16, from the centre to the edge of the disc.
 */
function thinBokeh(effect: DepthOfFieldEffect): void {
  const passes = effect as unknown as BokehPasses;
  for (const { fullscreenMaterial: material } of [
    passes.bokehFarBasePass,
    passes.bokehFarFillPass,
    passes.bokehNearBasePass,
    passes.bokehNearFillPass,
  ]) {
    material.fragmentShader = material.fragmentShader
      .replace("kernel64[32]", "kernel16[8]")
      .replace("kernel64[i]", "kernel16[i]")
      .replace("i<32;++i", "i<8;i+=2")
      .replace("i<8;++i", "i<8;i+=2")
      .replace("acc/64.0", "acc/8.0");
    material.needsUpdate = true;
  }
}

/** The parts of the composer and of a pass that the library keeps out of its public types. */
type Internals = EffectComposerImpl & { depthRenderTarget: WebGLRenderTarget | null };
type PassInternals = { scene: Scene; camera: Camera; effects: Effect[]; setEffects: (effects: Effect[]) => void };
const inside = (pass: EffectPass) => pass as unknown as PassInternals;

/** Frees what a pass holds, but not its effects: the two last passes share them. */
function disposePass(pass: EffectPass): void {
  inside(pass).setEffects([]);
  pass.dispose();
}

/**
 * Takes one composer down the quality levels. A new composer for each level froze the page: it made every buffer and
 * shader again in the frame that needed them. Here the last pass without the depth of field is there from the start,
 * its shader is compiled while the scene runs, and a step only goes from the one pass to the other.
 */
class Steps {
  private readonly full: EffectPass;
  private readonly plain: EffectPass;
  private readonly depthOfField: Effect;
  private compiled: "no" | "running" | "yes" = "no";

  constructor(readonly composer: EffectComposerImpl, camera: Camera) {
    this.full = composer.passes[1] as EffectPass;
    const { effects } = inside(this.full);
    this.depthOfField = effects.find((e) => e instanceof DepthOfFieldEffect)!;
    this.plain = new EffectPass(camera, ...effects.filter((e) => e !== this.depthOfField));
    // Both passes draw to the screen, and only one of them is on.
    composer.autoRenderToScreen = false;
    this.plain.renderToScreen = true;
    this.plain.enabled = false;
    composer.addPass(this.plain);
  }

  /** Compiles the shader of the pass that waits, while the other one draws. */
  warm(gl: WebGLRenderer): void {
    if (this.compiled !== "no") return;
    this.compiled = "running";
    const { scene, camera } = inside(this.plain);
    void gl.compileAsync(scene, camera).then(() => (this.compiled = "yes"));
  }

  /** Drops the depth of field. False while the shader is not ready: the present pass then draws on. */
  drop(): boolean {
    if (this.plain.enabled) return true;
    if (this.compiled !== "yes") return false;
    this.full.enabled = false;
    this.plain.enabled = true;
    disposePass(this.full);
    this.depthOfField.dispose();
    // The depth is not read any more, so it is not copied. The buffer keeps its depth texture: one that loses it also
    // loses the depth format that agrees with its samples, and WebGL then refuses every frame.
    const composer = this.composer as Internals;
    composer.passes[0]!.needsDepthBlit = false;
    composer.inputBuffer.resolveDepthBuffer = false;
    this.plain.setDepthTexture(null as unknown as Texture);
    composer.depthRenderTarget?.depthTexture?.dispose();
    composer.depthRenderTarget?.dispose();
    composer.depthRenderTarget = null;
    return true;
  }

  dispose(): void {
    disposePass(this.plain);
  }
}

/** Whether an object and all that it stands in are visible. */
function isShown(object: Object3D): boolean {
  for (let o: Object3D | null = object; o; o = o.parent) if (!o.visible) return false;
  return true;
}

/** Whether the shaders of an object are made and linked. three.js knows, but keeps it out of its types. */
function hasShader(gl: WebGLRenderer, mesh: Mesh): boolean {
  type Properties = { get: (material: Material) => { currentProgram?: { isReady: () => boolean } } };
  const { properties } = gl as unknown as { properties: Properties };
  return [mesh.material].flat().every((m) => properties.get(m).currentProgram?.isReady());
}

/**
 * Draws the materials that the scene has shown into a tiny buffer without samples, a few at a time. The driver
 * builds each material again for a buffer with another number of samples, and all of them at once are half a second of
 * freeze. Those that are out of sight now count too: they would stop the scroll later.
 *
 * The time sets the pace, not the frames. A renderer of two frames per second needs the lower level most, and at one
 * material for some frames it would wait a minute for it.
 */
class Rehearsal {
  private readonly target: WebGLRenderTarget;
  private readonly queue: Object3D[] = [];
  private readonly lights: Object3D[] = [];
  private last = performance.now() - REHEARSE_MS;

  constructor(composer: EffectComposerImpl, scene: Scene) {
    // The same formats as the real buffer, or the work is for nothing.
    this.target = composer.inputBuffer.clone();
    this.target.samples = 0;
    this.target.setSize(8, 8);
    const seen = new Set<string>();
    scene.traverse((o) => {
      if ((o as Light).isLight) this.lights.push(o);
      const { material, geometry } = o as Mesh;
      if (!material || !geometry) return;
      // Objects that share a material can still have a shader each.
      const variant = [o.type, o.receiveShadow, "isInstancedMesh" in o, ...Object.keys(geometry.attributes)];
      const key = [...[material].flat().map((m) => m.uuid), ...variant].join();
      if (seen.has(key)) return;
      seen.add(key);
      this.queue.push(o);
    });
  }

  /** Draws the materials that are due. True when all are done. */
  step(gl: WebGLRenderer, scene: Scene, camera: Camera): boolean {
    const due = Math.floor((performance.now() - this.last) / REHEARSE_MS);
    if (due > 0) this.last = performance.now();
    for (let i = 0; i < due; i++) if (this.drawNext(gl, scene, camera)) return true;
    return false;
  }

  /** Draws the next material. True when there is none. */
  private drawNext(gl: WebGLRenderer, scene: Scene, camera: Camera): boolean {
    // A material that was never drawn has no shader yet, and gets its first one for the buffer of its day.
    let next = this.queue.pop();
    while (next && !hasShader(gl, next as Mesh)) next = this.queue.pop();
    if (!next) {
      this.dispose();
      return true;
    }
    const restore: (() => void)[] = [];
    const lend = <T extends object, K extends keyof T>(on: T, key: K, value: T[K]) => {
      const old = on[key];
      on[key] = value;
      restore.push(() => (on[key] = old));
    };
    // The camera sees only this object, and the lights that are on now: another number of lights makes other shaders.
    const lit = this.lights.filter((light) => light.layers.test(camera.layers) && isShown(light));
    for (const o of [next, ...lit]) lend(o.layers, "mask", o.layers.mask | (1 << LAYER));
    lend(camera.layers, "mask", 1 << LAYER);
    lend(next, "frustumCulled", false);
    for (let o: Object3D | null = next; o; o = o.parent) lend(o, "visible", true);
    lend(scene, "matrixWorldAutoUpdate", false);
    lend(gl.shadowMap, "autoUpdate", false);
    gl.setRenderTarget(this.target);
    gl.render(scene, camera);
    gl.setRenderTarget(null);
    for (const undo of restore.reverse()) undo();
    return false;
  }

  dispose(): void {
    this.queue.length = 0;
    this.target.dispose();
  }
}

/** The lens of the scene: focus, bloom, tone, vignette and grain. */
export function Post({ quality, focus }: { quality: Quality; focus: RefObject<DepthOfFieldEffect | null> }) {
  // The composer and its effects are those of the first level: see `Steps`.
  const [first] = useState(quality);
  const composer = useRef<EffectComposerImpl>(null);
  const steps = useRef<Steps | null>(null);
  const frames = useRef(0);
  const rehearsal = useRef<Rehearsal | null>(null);
  const lens = useCallback(
    (effect: DepthOfFieldEffect | null) => {
      if (effect) thinBokeh(effect);
      focus.current = effect;
    },
    [focus],
  );
  useEffect(
    () => () => {
      steps.current?.dispose();
      steps.current = null;
      rehearsal.current?.dispose();
      rehearsal.current = null;
    },
    [],
  );

  // Before the composer draws, which has a later turn in the frame.
  useFrame(({ gl, scene, camera }) => {
    const now = composer.current;
    if (!now || now.passes.length < 2) return;
    const settled = frames.current++ > WARM_AFTER;
    if (first.depthOfField) {
      if (steps.current?.composer !== now) {
        steps.current?.dispose();
        steps.current = new Steps(now, camera);
      }
      if (settled || !quality.depthOfField) steps.current.warm(gl);
      if (quality.depthOfField || !steps.current.drop()) return;
      focus.current = null;
    }
    if (quality.samples > 0 || now.multisampling === 0) return;
    // Until the materials are ready the scene keeps its samples.
    rehearsal.current ??= new Rehearsal(now, scene);
    if (rehearsal.current.step(gl, scene, camera)) now.multisampling = 0;
  });

  return (
    <EffectComposer ref={composer} multisampling={first.samples}>
      {first.depthOfField ? (
        <DepthOfField ref={lens} target={[0, 0, 0]} worldFocusRange={FOCUS_RANGE} bokehScale={1.6} />
      ) : (
        <></>
      )}
      <Bloom ref={peakBloom} intensity={0.9} luminanceThreshold={BLOOM_FROM} luminanceSmoothing={0.2} mipmapBlur />
      {/* Neutral keeps the hue of the tokens. ACES turns the danger red to orange and the signal to white. */}
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      <Vignette offset={0.28} darkness={0.55} />
      <Noise blendFunction={BlendFunction.SOFT_LIGHT} opacity={0.06} />
    </EffectComposer>
  );
}
