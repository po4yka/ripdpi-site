import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { smoothstep, usePalette, type Palette } from "./kit";
import { HOLES, ride, TUBE_R, TUNNEL_LENGTH, WALL } from "./ride";

/** The bricks of the wall as `brickMaps` lays them (Props.tsx): courses from the top, every second one half a brick on. */
const BRICKS = /* glsl */ `
  const vec2 BRICK = vec2(2.2 / 3.0, 0.3125);
  // The distance to the nearest joint, and a number for the brick. x runs along the face, y down from the top.
  vec2 brickAt(vec2 p, out vec2 middle) {
    float course = floor(p.y / BRICK.y);
    float along = p.x / BRICK.x + 1.5 - 0.5 * mod(course, 2.0);
    vec2 cell = vec2(floor(along), course);
    vec2 in01 = vec2(along - cell.x, p.y / BRICK.y - course);
    middle = vec2((cell.x + 0.5 - 1.5 + 0.5 * mod(course, 2.0)) * BRICK.x, (course + 0.5) * BRICK.y);
    vec2 edge = min(in01, 1.0 - in01) * BRICK;
    return vec2(min(edge.x, edge.y), fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453));
  }
  // How far a brick has emptied to its outline, when the faces are open to the radius uOpen around the tunnel.
  float emptied(vec2 middle, float seed, float open, vec2 axis) {
    return smoothstep(0.0, 0.5, open - length(middle - axis) - seed * 0.5);
  }`;

/** How far the bricks of a face have emptied, as a radius, for a camera this far in front of it. */
const openAt = (distance: number, start: number, end: number) => 2.6 * (1 - smoothstep(end, start, distance));

/** The state that the wall and its inside share: how far the face on the way in is open, and the one on the way out. */
export interface Bore {
  uIn: { value: number };
  uOut: { value: number };
}
export const makeBore = (): Bore => ({ uIn: { value: 0 }, uOut: { value: 0 } });

const axisOf = (i: number) => new THREE.Vector2(0, WALL.h - HOLES[i]!.at.y);

/**
 * Lets the face of the wall that the tunnel goes into empty to the outlines of its bricks, from the tunnel outwards.
 * Side-on it stays shut, and the wall is as solid as before.
 */
export function openFace(material: THREE.MeshStandardMaterial, bore: Bore, palette: Palette): void {
  const uniforms = { uIn: bore.uIn, uAxis: { value: axisOf(0) }, uLine: { value: palette.signal } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWall;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWall = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 vWall; uniform float uIn; uniform vec2 uAxis; uniform vec3 uLine;\n${BRICKS}`)
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        // The bricks that stand out of the front are whole boxes: their backs are in the wall, where the camera goes.
        if (uIn > 0.0 && abs(vWall.x) < ${(WALL.w / 2 - 0.02).toFixed(3)} && vWall.z < ${(WALL.w / 2 - 0.01).toFixed(3)} && vWall.y < ${(WALL.h - 0.01).toFixed(3)}) discard;
        if (uIn > 0.0 && vWall.x < ${(-WALL.w / 2 + 0.02).toFixed(3)}) {
          vec2 middle;
          vec2 brick = brickAt(vec2(vWall.z, ${WALL.h.toFixed(3)} - vWall.y), middle);
          float gone = emptied(middle, brick.y, uIn, uAxis);
          if (brick.x > mix(0.17, 0.016, gone)) discard;
          totalEmissiveRadiance += uLine * gone * 0.8;
        }`,
      );
  };
  material.customProgramCacheKey = () => "brick-face";
}

/**
 * What only the camera in the tunnel sees: the light rings on the inside of the glass, and the inside of the wall, dark,
 * with nothing in it but the outlines of its bricks.
 */
export function BoreInside({ tube, bore }: { tube: THREE.BufferGeometry; bore: Bore }) {
  const palette = usePalette();
  const group = useRef<THREE.Group>(null!);
  const warm = useRef(0);
  const rings = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        transparent: true,
        depthWrite: false,
        uniforms: { tint: { value: palette.signalGlow }, uOn: { value: 0 } },
        vertexShader:
          "varying vec2 vUv; varying vec3 vView; varying vec3 vN; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vUv = uv; vView = -mv.xyz; vN = normalMatrix * normal; gl_Position = projectionMatrix * mv; }",
        // A ring keeps its light under the bloom, but for every fourth. Near the eye all of it thins out, so that the
        // camera goes in and out through the glass without a cut. Far off, rings closer than a pixel are an even haze.
        fragmentShader: `
          uniform vec3 tint; uniform float uOn; varying vec2 vUv; varying vec3 vView; varying vec3 vN;
          void main() {
            float at = vUv.x * ${(TUNNEL_LENGTH / 0.8).toFixed(3)};
            float d = abs(fract(at) - 0.5);
            float soft = fwidth(at);
            float bright = mod(floor(at), 4.0) < 0.5 ? 1.0 : 0.0;
            float w = 0.022 + 0.02 * bright;
            float line = (1.0 - smoothstep(w, w + soft * 1.5, d)) * min(1.0, 2.0 * w / max(soft, 1e-4));
            float far = length(vView);
            float rim = pow(max(0.0, 1.0 - abs(dot(normalize(vN), normalize(vView)))), 3.0);
            float a = 0.05 + 0.16 * rim * (1.0 - smoothstep(2.0, 7.0, far)) + line * mix(0.55, 0.85, bright);
            gl_FragColor = vec4(tint, a * uOn * smoothstep(0.25, 0.9, far));
            #include <colorspace_fragment>
          }`,
      }),
    [palette],
  );
  const inside = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        uniforms: {
          uOut: bore.uOut,
          uAxis: { value: axisOf(1) },
          fill: { value: palette.night },
          pale: { value: palette.nightLight },
          tint: { value: palette.signal },
        },
        vertexShader:
          "varying vec3 vAt; varying vec3 vN; varying vec3 vView; void main() { vAt = position; vN = normal; vec4 mv = modelViewMatrix * vec4(position, 1.0); vView = mv.xyz; gl_Position = projectionMatrix * mv; }",
        fragmentShader: `
          uniform float uOut; uniform vec2 uAxis; uniform vec3 fill; uniform vec3 pale; uniform vec3 tint;
          varying vec3 vAt; varying vec3 vN; varying vec3 vView;
          ${BRICKS}
          void main() {
            float down = ${(WALL.h / 2).toFixed(3)} - vAt.y;
            bool end = abs(vN.x) > 0.5;
            vec2 p = vec2(end ? vAt.z : vAt.x, down);
            vec2 middle;
            vec2 brick = brickAt(p, middle);
            if (end && vAt.x > 0.0 && brick.x > mix(0.17, 0.016, emptied(middle, brick.y, uOut, uAxis))) discard;
            float soft = fwidth(p.y) + fwidth(p.x);
            float line = 1.0 - smoothstep(0.012, 0.012 + soft, brick.x);
            // The tunnel lights the bricks around it.
            float near = 1.0 - smoothstep(0.3, 2.2, length(vec2(vAt.z, down - uAxis.y)));
            gl_FragColor = vec4(mix(fill * 0.5, mix(pale * 0.3, tint * 0.9, near), line), 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [palette, bore],
  );
  // The hidden bricks between the faces: slices of the wall with only the outlines, clear of the tunnel.
  const slice = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        uniforms: { uAxisY: { value: 0 }, tint: { value: palette.signal } },
        vertexShader:
          "varying vec3 vAt; varying float vFar; void main() { vAt = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vFar = -mv.z; gl_Position = projectionMatrix * mv; }",
        fragmentShader: `
          uniform vec3 tint; varying vec3 vAt; varying float vFar;
          ${BRICKS}
          void main() {
            vec2 p = vec2(vAt.x, ${(WALL.h / 2).toFixed(3)} - vAt.y);
            vec2 middle;
            vec2 brick = brickAt(p, middle);
            float r = length(vec2(vAt.x, vAt.y - ${((HOLES[0]!.at.y + HOLES[1]!.at.y) / 2 - WALL.h / 2).toFixed(3)}));
            float line = 1.0 - smoothstep(0.01, 0.01 + fwidth(p.y) + fwidth(p.x), brick.x);
            gl_FragColor = vec4(tint, line * 0.5 * step(${(TUBE_R + 0.12).toFixed(2)}, r) * (1.0 - smoothstep(0.7, 1.6, r)) * smoothstep(0.1, 0.6, vFar));
            #include <colorspace_fragment>
          }`,
      }),
    [palette],
  );
  useEffect(() => () => (rings.dispose(), inside.dispose(), slice.dispose()), [rings, inside, slice]);

  useFrame(() => {
    // Drawn, unseen, in the first frames: its shaders compile while the page loads and not on the way into the tunnel.
    group.current.visible = ride.on > 0 || warm.current++ < 2;
    rings.uniforms.uOn!.value = ride.on;
    // Along the tunnel, so the wall stays shut while the camera is still out at the side.
    const [way, out] = [(HOLES[0]!.u - ride.u) * TUNNEL_LENGTH, (HOLES[1]!.u - ride.u) * TUNNEL_LENGTH];
    bore.uIn.value = ride.on * openAt(way, 2.8, 0.7);
    bore.uOut.value = ride.on * openAt(out, 1.7, 0.35);
  });

  return (
    <group ref={group} visible={false} userData={{ noShadow: true }}>
      <mesh frustumCulled={false} geometry={tube} material={rings} renderOrder={1} />
      <mesh frustumCulled={false} position={[WALL.x, WALL.h / 2, 0]} material={inside}>
        {/* A hair inside the wall, so the two do not fight for a pixel. */}
        <boxGeometry args={[WALL.w - 0.02, WALL.h, WALL.w - 0.02]} />
      </mesh>
      {[-0.55, 0, 0.55].map((dx) => (
        <mesh key={dx} frustumCulled={false} position={[WALL.x + dx, WALL.h / 2, 0]} rotation-y={Math.PI / 2} material={slice}>
          <planeGeometry args={[WALL.w - 0.04, WALL.h]} />
        </mesh>
      ))}
    </group>
  );
}
