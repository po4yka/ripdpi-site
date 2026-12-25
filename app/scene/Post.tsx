import { Bloom, DepthOfField, EffectComposer, Noise, ToneMapping, Vignette } from "@react-three/postprocessing";
import { BlendFunction, ToneMappingMode, type BloomEffect, type DepthOfFieldEffect } from "postprocessing";
import type { RefObject } from "react";

import { FOCUS_RANGE } from "./Director";
import { BLOOM_FROM } from "./kit";
import type { Quality } from "./quality";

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

/** The lens of the scene: focus, bloom, tone, vignette and grain. */
export function Post({ level, quality, focus }: { level: number; quality: Quality; focus: RefObject<DepthOfFieldEffect | null> }) {
  return (
    // A new composer for each level: one that loses its depth of field keeps a multisampled buffer whose depth format no
    // longer agrees with the rest, and WebGL then refuses every frame.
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
  );
}
