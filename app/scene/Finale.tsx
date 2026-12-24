import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { arc, hash, usePalette, useSceneTime } from "./kit";
import { CABLE_Z } from "./Scenery";
import { sheetGeometry } from "./sheet";
import { finaleShot } from "./shots";

/** The ghosts of the river, and the stretch of the route it runs: from the first wall to the grave. */
const GHOSTS = 52;
const RIVER = { from: 4, to: 136 };
/** Units each second: slower than the packets of the cable, so the two do not read as one. */
const SPEED = 2.4;

/**
 * The end of the story: small ghosts flow along the live cable to the reader. One instanced mesh, moved by its shader, so
 * a frame costs one draw and no upload. The ghosts are lit in the shader by the moon and by the cable under them: at
 * this size the fourteen lights of the scene would cost a phone far more than they show.
 */
function River() {
  const palette = usePalette();
  const time = useSceneTime();
  const mesh = useRef<THREE.InstancedMesh>(null!);
  const geometry = useMemo(() => {
    // A copy, because the seeds belong to the river and not to every ghost of this size.
    const g = sheetGeometry(0.24).clone();
    // Its place in the river, its lane, its height and its size.
    const seed = Float32Array.from({ length: GHOSTS * 4 }, (_, n) => {
      const i = Math.floor(n / 4);
      return n % 4 === 0 ? (i + hash(i + 70) * 0.8) / GHOSTS : hash(n + 7100);
    });
    g.setAttribute("seed", new THREE.InstancedBufferAttribute(seed, 4));
    return g;
  }, []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        fog: true,
        uniforms: {
          ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
          time: { value: 0 },
          share: { value: 0 },
          sheet: { value: palette.sheet },
          signal: { value: palette.signal },
          eye: { value: palette.eye },
        },
        vertexShader: `
          #include <common>
          #include <fog_pars_vertex>
          attribute vec4 seed; uniform float time; uniform float share; varying vec3 vSheet; varying vec3 vN; varying vec3 vV;
          void main() {
            float along = fract(seed.x + time * ${(SPEED / (RIVER.to - RIVER.from)).toFixed(6)});
            float turn = seed.w * 40.0;
            // It grows out of the far dark and is gone before the grave, so no ghost comes or goes by a cut.
            float size = (0.3 + 0.16 * seed.w) * share * smoothstep(0.0, 0.04, along) * (1.0 - smoothstep(0.95, 1.0, along));
            vec3 p = position;
            float hem = max(0.0, 1.0 - p.y / 0.9);
            p.y += hem * 0.12 * sin(time * 6.0 + p.x * 4.2 + turn);
            // The hem trails behind, and the ghost leans into its way.
            p.z += 0.1 * p.y - 0.4 * hem;
            // It faces the end of the route: its front, z, is the x of the world.
            vec3 at = vec3(p.z, p.y, -p.x) * size;
            at.x += mix(${RIVER.from.toFixed(1)}, ${RIVER.to.toFixed(1)}, along) + 0.5 * sin(time * 0.4 + turn);
            at.y += 0.45 + seed.z * 1.1 + 0.12 * sin(time * 1.7 + turn);
            // Behind the walls and the barriers, which the cable passes too.
            at.z += ${(CABLE_Z - 0.55).toFixed(2)} + (seed.y - 0.5) * 1.5 + 0.2 * sin(time * 0.6 + turn * 1.3);
            vec4 mvPosition = viewMatrix * vec4(at, 1.0);
            vSheet = position; vN = vec3(normal.z, normal.y, -normal.x); vV = cameraPosition - at;
            gl_Position = projectionMatrix * mvPosition;
            #include <fog_vertex>
          }`,
        fragmentShader: `
          #include <common>
          #include <fog_pars_fragment>
          uniform vec3 sheet; uniform vec3 signal; uniform vec3 eye; varying vec3 vSheet; varying vec3 vN; varying vec3 vV;
          void main() {
            vec3 n = normalize(vN);
            float moon = max(0.0, dot(n, vec3(0.42, 0.36, -0.83)));
            float rim = pow(1.0 - abs(dot(n, normalize(vV))), 2.0);
            float low = 1.0 - smoothstep(0.0, 2.6, vSheet.y);
            vec3 color = sheet * (0.3 + 0.6 * moon) + signal * (0.6 * low + 0.35 * rim);
            float d = length(vec2(abs(vSheet.x) - 0.52, vSheet.y - 2.2) / vec2(0.21, 0.48));
            float soft = fwidth(d);
            color = mix(color, eye, vSheet.z > 0.0 ? 1.0 - smoothstep(1.0 - soft, 1.0 + soft, d) : 0.0);
            gl_FragColor = vec4(color, 1.0);
            #include <colorspace_fragment>
            #include <fog_fragment>
          }`,
      }),
    [palette],
  );
  useEffect(() => () => (geometry.dispose(), material.dispose()), [geometry, material]);
  useFrame(() => {
    mesh.current.visible = arc.finale > 0;
    material.uniforms.time!.value = time.current;
    // They are there before the camera has turned to them.
    material.uniforms.share!.value = Math.min(1, arc.finale * 4);
  });
  return <instancedMesh ref={mesh} args={[geometry, material, GHOSTS]} frustumCulled={false} visible={false} userData={{ noShadow: true }} />;
}

/** What the live cable throws on the soil: from the end of the route it draws the way back to the vanishing point. */
function CableLight() {
  const palette = usePalette();
  const mesh = useRef<THREE.Mesh>(null!);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        blending: THREE.AdditiveBlending,
        uniforms: { tint: { value: palette.signal }, share: { value: 0 } },
        vertexShader:
          "varying float vAcross; varying float vDeep; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vAcross = uv.y; vDeep = -mv.z; gl_Position = projectionMatrix * mv; }",
        // Light added to the ground cannot take the fog's colour: it goes out with the distance instead.
        fragmentShader:
          "uniform vec3 tint; uniform float share; varying float vAcross; varying float vDeep; void main() { float a = pow(1.0 - abs(vAcross * 2.0 - 1.0), 3.0); gl_FragColor = vec4(tint, 0.34 * a * share * (1.0 - smoothstep(20.0, 150.0, vDeep)));\n#include <colorspace_fragment>\n}",
      }),
    [palette],
  );
  useEffect(() => () => material.dispose(), [material]);
  useFrame(() => {
    mesh.current.visible = arc.finale > 0;
    material.uniforms.share!.value = arc.finale;
  });
  return (
    <mesh ref={mesh} material={material} position={[RIVER.to / 2, 0.03, CABLE_Z]} rotation-x={-Math.PI / 2} visible={false} userData={{ noShadow: true }}>
      <planeGeometry args={[RIVER.to, 6.5]} />
    </mesh>
  );
}

const CENTRE = new THREE.Vector3();
/** A prop whose radius is under this share of its distance is some twenty pixels across on a desktop screen. */
const SMALL = 0.0085;
/** What counts of the radius of a thing made of thin parts, as a wire: they are under a pixel long before the whole is. */
const FINE = 0.4;

/** Whether the last shot, from `eye` on the route, does without this mesh. `leaves`: its station said so. */
function unseen(o: THREE.Object3D, leaves: boolean, eye: number): boolean {
  const mesh = o as THREE.Mesh;
  if (!mesh.isMesh || (o as THREE.InstancedMesh).isInstancedMesh) return false;
  if (leaves || o.userData.far) return leaves;
  const g = mesh.geometry;
  if (!g.boundingSphere) g.computeBoundingSphere();
  // Words that are not set yet have no size.
  if (!g.boundingSphere || g.boundingSphere.radius < 0) return false;
  const away = eye - CENTRE.copy(g.boundingSphere.center).applyMatrix4(o.matrixWorld).x;
  // By its full size, not by where its play stands: a thing that grows and goes in a loop is not left out for good.
  const radius = g.boundingSphere.radius * Math.max(1, o.matrixWorld.getMaxScaleOnAxis()) * (o.userData.fine ? FINE : 1);
  return away > 28 && (radius < SMALL * away || away - radius > 140);
}

/**
 * From the end of the route every station is in the frame at once. This leaves out what is too small or too deep in the
 * fog to see from there, by the size of each mesh, so a station needs no list of its own. It takes them off the
 * camera's layer: hiding a group would also take away its lights, and every material would compile again.
 * `userData.far` keeps a small thing that shows by its light, `userData.fine` marks a thing made of thin
 * parts, and `userData.leaves` takes a thing out with all its parts, whatever its size.
 */
function FarProps() {
  const scene = useThree((s) => s.scene);
  const size = useThree((s) => s.size);
  const hidden = useRef<THREE.Object3D[]>([]);
  useFrame(() => {
    const on = arc.finale > 0;
    if (on === hidden.current.length > 0) return;
    hidden.current.forEach((o) => o.layers.enable(0));
    hidden.current = [];
    if (!on) return;
    const eye = finaleShot(size.width / size.height, size.height);
    const walk = (o: THREE.Object3D, out: boolean) => {
      const leaves = out || !!o.userData.leaves;
      if (unseen(o, leaves, eye.x)) {
        o.layers.disable(0);
        hidden.current.push(o);
      }
      o.children.forEach((c) => walk(c, leaves));
    };
    // A page that opens here has drawn nothing yet, so nothing has its place in the world.
    scene.updateMatrixWorld();
    walk(scene, false);
  });
  return null;
}

export function Finale() {
  return (
    <>
      <FarProps />
      <CableLight />
      <River />
    </>
  );
}
