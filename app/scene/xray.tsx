import { useEffect, useMemo } from "react";
import * as THREE from "three";

import { story } from "~/story/progress";
import { usePalette } from "./kit";

/**
 * The scanner's beam as an X-ray: what it crosses turns see-through and shows what is in it. The wall station aims
 * the beam once in a frame; everything that can be read asks the same uniforms, so nothing is set for each packet.
 *
 * A packet opts in with `<XrayShell>` as the material of its box and `<XrayName>` beside the box. A ghost opts in
 * with its `scanned` prop: the beam finds nothing in it.
 */
export const beam = {
  /** The tip of the beam, in the world. */
  uBeamO: { value: new THREE.Vector3(0, -1000, 0) },
  /** The inner normals of the two planes that hold the eye and touch the sides of the beam. */
  uBeamA: { value: new THREE.Vector3(0, -1, 0) },
  uBeamB: { value: new THREE.Vector3(0, -1, 0) },
};

const sight = new THREE.Vector3();
const across = new THREE.Vector3();
const side = new THREE.Vector3();

/**
 * Aims the beam: a cone from `origin` along `axis` (a unit vector). The reader sees a cone as a flat wedge, so the
 * test is against the two sides of that wedge: the cut in a packet then meets the edge of the light on the screen,
 * however far behind the axis of the beam the packet stands.
 */
export function aimBeam(origin: THREE.Vector3, axis: THREE.Vector3, halfAngle: number, eye: THREE.Vector3): void {
  sight.subVectors(origin, eye).normalize();
  across.copy(axis).addScaledVector(sight, -axis.dot(sight));
  const a = Math.min(1, Math.sin(halfAngle) / Math.max(across.length(), 1e-4));
  across.normalize();
  side.crossVectors(sight, across);
  const b = Math.sqrt(1 - a * a);
  beam.uBeamO.value.copy(origin);
  beam.uBeamA.value.copy(across).multiplyScalar(a).addScaledVector(side, b);
  beam.uBeamB.value.copy(across).multiplyScalar(a).addScaledVector(side, -b);
}

/** `inBeam(world)`: how deep a place is in the beam, in world units from its nearer side; negative is outside. */
export const BEAM_GLSL = `
  uniform vec3 uBeamO; uniform vec3 uBeamA; uniform vec3 uBeamB;
  float inBeam(vec3 world) { vec3 v = world - uBeamO; return min(dot(uBeamA, v), dot(uBeamB, v)); }
  /** The line of light where the side of the beam cuts a surface. */
  float beamCut(float depth) { return 1.0 - smoothstep(0.015, 0.045, abs(depth)); }
`;

const shellKey = () => "xray-shell";

/**
 * The shell of a packet, for a box of this `size` around its own centre. In the beam only the edges of the box stay,
 * near and far ones, in the material's colour. The rest is cut away, not blended, so the shell is an opaque thing and
 * needs no place in the order of the see-through ones.
 */
export function XrayShell({ size, ref }: { size: [number, number, number]; ref?: React.Ref<THREE.MeshStandardMaterial> }) {
  const palette = usePalette();
  const [w, h, d] = size;
  const compile = useMemo(() => {
    const own = { uHalf: { value: new THREE.Vector3(w / 2, h / 2, d / 2) }, uCut: { value: palette.dangerGlow }, uHollow: { value: palette.night } };
    return (shader: THREE.WebGLProgramParametersWithUniforms) => {
      Object.assign(shader.uniforms, beam, own);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vWorld; varying vec3 vBox;")
        .replace("#include <project_vertex>", "#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz; vBox = position;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>\nuniform vec3 uHalf; uniform vec3 uCut; uniform vec3 uHollow; varying vec3 vWorld; varying vec3 vBox;\n${BEAM_GLSL}`)
        .replace(
          "#include <clipping_planes_fragment>",
          `#include <clipping_planes_fragment>
          float depth = inBeam(vWorld);
          float cut = beamCut(depth);
          // On an edge of the box two of the three are 1, so the middle one tells how near the edge is.
          vec3 q = abs(vBox) / uHalf;
          float edge = smoothstep(0.86, 0.91, max(min(q.x, q.y), min(max(q.x, q.y), q.z)));
          if (depth > 0.0 && max(edge, cut) < 0.02) discard;`,
        )
        .replace(
          "#include <tonemapping_fragment>",
          `// The lines run out into the dark before they end, which softens the steps of the cut.
          if (depth > 0.0) gl_FragColor.rgb = mix(uHollow, diffuse * (gl_FrontFacing ? 1.0 : 0.35), edge);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, uCut, cut);
          #include <tonemapping_fragment>`,
        );
    };
  }, [palette, w, h, d]);
  return (
    <meshStandardMaterial
      ref={ref}
      color={palette.paper}
      roughness={0.8}
      side={THREE.DoubleSide}
      onBeforeCompile={compile}
      customProgramCacheKey={shellKey}
    />
  );
}

/** The canvas of a name: a card of two lines, so the letters are large enough for a phone. */
const [CARD_W, CARD_H] = [512, 300];

/** What a plain packet, a box of this `size`, holds: the name of the site, for all to read. It shows only in the beam. */
export function XrayName({ size, lines = ["example", ".org"] }: { size: [number, number, number]; lines?: [string, string] }) {
  const palette = usePalette();
  const [first, second] = lines;
  const width = size[0] * 0.8;
  const card = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = CARD_W;
    canvas.height = CARD_H;
    const t = new THREE.CanvasTexture(canvas);
    t.anisotropy = 8;
    return t;
  }, []);
  useEffect(() => {
    let gone = false;
    const font = '700 134px "Geist Variable", sans-serif';
    const draw = () => {
      if (gone) return;
      const g = (card.image as HTMLCanvasElement).getContext("2d")!;
      g.fillStyle = "#000";
      g.fillRect(0, 0, CARD_W, CARD_H);
      g.fillStyle = "#fff";
      g.font = font;
      g.textAlign = "center";
      g.fillText(first, CARD_W / 2, 128, CARD_W - 16);
      g.fillText(second, CARD_W / 2, 252, CARD_W - 16);
      card.needsUpdate = true;
    };
    draw();
    // The face may still be on its way: the name is drawn again when it is there.
    void document.fonts.load(font, first + second).then(() => {
      draw();
      // A scene that stands still draws no frame by itself.
      story.invalidate?.();
    }, () => {});
    return () => void (gone = true);
  }, [card, first, second]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { ...beam, uCard: { value: card }, uInk: { value: palette.nightLight }, uHollow: { value: palette.night } },
        vertexShader:
          "varying vec2 vUv; varying vec3 vWorld; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
        fragmentShader: `
          uniform sampler2D uCard; uniform vec3 uInk; uniform vec3 uHollow; varying vec2 vUv; varying vec3 vWorld;
          ${BEAM_GLSL}
          void main() {
            float ink = smoothstep(0.1, 0.65, texture2D(uCard, vUv).r);
            // A dark that thins out to its sides stands behind the letters: the lit ground must not eat them.
            vec2 off = abs(vUv - 0.5) * 2.0;
            float back = 0.8 * (1.0 - smoothstep(0.75, 1.0, off.x)) * (1.0 - smoothstep(0.75, 1.0, off.y));
            float lit = smoothstep(0.0, 0.03, inBeam(vWorld));
            gl_FragColor = vec4(mix(uHollow, uInk, ink), max(ink, back) * lit);
            #include <colorspace_fragment>
          }`,
      }),
    [card, palette],
  );
  useEffect(() => () => card.dispose(), [card]);
  useEffect(() => () => material.dispose(), [material]);
  return (
    // After the beam, so the light does not wash out the letters.
    // Close behind the front face, so no edge of the box comes between the letters and the eye.
    <mesh position={[0, 0, size[2] * 0.42]} material={material} renderOrder={2} userData={{ noShadow: true }}>
      <planeGeometry args={[width, (width * CARD_H) / CARD_W]} />
    </mesh>
  );
}
