import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import * as THREE from "three";

import { opening } from "~/story/opening";
import { skipFrame } from "./QualityMonitor";

/** A program of three.js, with the question that its types leave out: has the driver finished it? */
type Program = NonNullable<THREE.WebGLInfo["programs"]>[number] & { isReady(): boolean };

/** One thing to build a program for. `x` is where it stands along the route. */
interface Job {
  x: number;
  build: () => void;
}

/** The longest wait for an idle moment, in milliseconds: a scene that is always busy still gets its programs. */
const PATIENCE = 250;
/** The time that a driver gets for a program, in milliseconds, where it cannot say when the program is ready. */
const GRACE = 150;
/** The time for one go at the jobs, in milliseconds. Most of them find their program there, and take almost none of it. */
const GO = 4;

/** Stands for one object, without its children, where the renderer wants a scene to compile. */
class Only extends THREE.Object3D {
  constructor(private readonly object: THREE.Object3D) {
    super();
  }
  override traverse(callback: (object: THREE.Object3D) => void): void {
    callback(this.object);
  }
}

/** Calls back in an idle moment, or soon after in a browser that does not tell of them. */
function whenIdle(work: () => void): () => void {
  if (!("requestIdleCallback" in window)) {
    const timer = setTimeout(work, 30);
    return () => clearTimeout(timer);
  }
  const id = requestIdleCallback(work, { timeout: PATIENCE });
  return () => cancelIdleCallback(id);
}

/** The side that the shadow pass of three.js draws for a material (WebGLShadowMap.js). */
const SHADOW_SIDE = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide };

/** The material that the shadow pass gives to something of this material, as far as its program goes. */
function depthMaterial(material: THREE.MeshStandardMaterial): THREE.MeshDepthMaterial {
  const { map, alphaMap, alphaTest } = material;
  return new THREE.MeshDepthMaterial({ map, alphaMap, alphaTest, side: material.shadowSide ?? SHADOW_SIDE[material.side] });
}

/** An object that draws the same way with another material. */
function withMaterial(mesh: THREE.Mesh, material: THREE.Material): THREE.Mesh {
  if (!(mesh instanceof THREE.InstancedMesh)) return new THREE.Mesh(mesh.geometry, material);
  const copy = new THREE.InstancedMesh(mesh.geometry, material, 0);
  copy.instanceColor = mesh.instanceColor;
  return copy;
}

/**
 * Builds the programs of the whole scene, also of what is hidden or out of the frame, in idle moments: one at a time,
 * those nearest to the camera first. Without this the first draw of each thing builds its program, and the reader's
 * first scroll stops for it. Nothing is drawn. Returns the way to stop it and to let its own materials go.
 */
function warmUp(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): () => void {
  // The scene is drawn into the buffers of the effect composer, and a program for the canvas is another one.
  const target = new THREE.WebGLRenderTarget(1, 1);
  const depths = new Map<string, THREE.MeshDepthMaterial>();
  const programs = () => (gl.info.programs ?? []) as Program[];
  const known = new Set(programs());

  const compile = (object: THREE.Object3D) => {
    const before = gl.getRenderTarget();
    gl.setRenderTarget(target);
    gl.compile(new Only(object), camera, scene);
    gl.setRenderTarget(before);
  };

  const jobs: Job[] = [];
  const seen = new Set<string>();
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.material) return;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const instanced = mesh instanceof THREE.InstancedMesh ? (mesh.instanceColor ? "coloured" : "instanced") : "";
    const x = mesh.matrixWorld.elements[12];
    const key = `${materials.map((m) => m.uuid).join()} ${instanced}`;
    if (!seen.has(key)) {
      seen.add(key);
      for (const material of materials) {
        if (!material.userData.fades) continue;
        jobs.push({
          x,
          build: () => {
            // The other program of a thing that fades. The compile below puts the one of this moment back.
            material.transparent = !material.transparent;
            compile(mesh);
            material.transparent = !material.transparent;
            compile(mesh);
          },
        });
      }
      jobs.push({ x, build: () => compile(mesh) });
    }
    if (!mesh.isMesh) return;
    for (const material of materials as THREE.MeshStandardMaterial[]) {
      // What fades casts a shadow only while it is solid.
      if (!mesh.castShadow && !material.userData.fades) continue;
      const depth = depthMaterial(material);
      const { normal, uv } = mesh.geometry.attributes;
      const kind = [instanced, depth.side, depth.map?.channel, depth.alphaMap?.channel, depth.alphaTest > 0, !!normal, !!uv].join();
      if (depths.has(kind)) continue;
      depths.set(kind, depth);
      jobs.push({
        x,
        build: () => {
          // The shadow pass draws without the scene, so its programs know of no fog.
          const { fog } = scene;
          scene.fog = null;
          compile(withMaterial(mesh, depth));
          scene.fog = fog;
        },
      });
    }
  });
  const from = camera.position.x;
  jobs.sort((a, b) => Math.abs(b.x - from) - Math.abs(a.x - from));

  /** Programs that the driver still works on. */
  let building: Program[] = [];
  const grace = gl.extensions.has("KHR_parallel_shader_compile") ? 0 : GRACE;
  let since = 0;
  let cancel = whenIdle(step);
  function step(): void {
    if (gl.getContext().isContextLost()) return;
    // The lens can drop a program of its own on the way, and such a one is never ready.
    building = building.filter((program) => programs().includes(program));
    if (performance.now() - since >= grace && building.every((program) => program.isReady())) {
      // This can hold up a frame, most of all where the driver cannot say when a program is ready.
      skipFrame();
      // The first use of a program asks the driver for its uniforms, and waits for the answers. So this uses it.
      building.forEach((program) => program.getUniforms());
      building = [];
      const end = performance.now() + GO;
      while (jobs.length && !building.length && performance.now() < end) {
        jobs.pop()!.build();
        building = programs().filter((program) => !known.has(program));
        building.forEach((program) => known.add(program));
      }
      if (building.length) since = performance.now();
      else if (!jobs.length) return;
    }
    cancel = whenIdle(step);
  }

  return () => {
    cancel();
    target.dispose();
    depths.forEach((material) => material.dispose());
  };
}

/**
 * Starts the warm-up when the opening is over, or the reader has scrolled past it. A slow device has no idle moment
 * before that: there the warm-up would take its time from the frames of the opening, and hold the page's words back.
 */
export function WarmUp({ title }: { title: { current: unknown } }) {
  const stop = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      stop.current?.();
      stop.current = null;
    },
    [],
  );
  useFrame(({ gl, scene, camera }) => {
    if (title.current && opening.drift === 1) stop.current ??= warmUp(gl, scene, camera);
  });
  return null;
}
