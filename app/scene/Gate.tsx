import { Text } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { Shadow } from "./Ghost";
import { arc, hash, noiseTexture, since, smoothstep, useMaterials, usePalette, useSceneTime, type Palette } from "./kit";
import { block, crackGeometry, growCrack, merged, rod, toned } from "./shapes";
import { FONT } from "./Tomb";

/** The size of a barrier: one unit of the app's drawing (BarrierScene.kt) in the world. */
const U = 0.075;
/** The opening of the arch: half its width, and the height at which its sides turn into the arc. */
const OPEN = 10.5 * U;
const SPRING = 34 * U;
/** The ring of stones around it, and how deep the barrier is. */
const RING = 7 * U;
const DEPTH = 0.92;
const LAMP_Y = 60.5 * U;
/** The face of the door stands this far behind the face of the arch. */
const DOOR_Z = DEPTH / 2 - 0.22;
export const GATE_H = SPRING + OPEN + RING;
/** The lamps stay under the words of the chapter. */
const SCALE = 0.9;

// The cracks of the app's barrier, in its units: down the door from the top, two branches, and one in the arch.
const scale = (list: number[]) => Array.from({ length: list.length / 2 }, (_, i): [number, number] => [list[i * 2]! * U, list[i * 2 + 1]! * U]);
const DOOR_CRACK = scale([2, 47, -4, 36, 3, 27, -3, 17, 2, 8, -2, 0.5]);
const DOOR_BRANCH_A = scale([3, 27, 9, 22]);
const DOOR_BRANCH_B = scale([-3, 17, -10, 13]);
const ARCH_CRACK = scale([-11.4, 27, -14, 33, -11.6, 38, -14.4, 43.5]);

/** The arch, stone by stone: two jambs of courses, a ring of wedges and its keystone. */
function archStones(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const courses = 8;
  const h = SPRING / courses;
  for (const side of [-1, 1]) {
    for (let i = 0; i < courses; i++) {
      const n = i * 5 + (side + 1) * 40;
      // Long and short stones in turn, so the outer edge is toothed as a real quoin is.
      const w = RING + (i % 2 ? 0.1 : 0) + hash(n) * 0.03;
      const d = DEPTH + (i % 2 ? 0 : 0.05) + hash(n + 1) * 0.03;
      parts.push(toned(block(w - 0.012, h - 0.022, d, side * (OPEN + w / 2), (i + 0.5) * h, 0, 0.035), 0.78 + hash(n + 2) * 0.3));
    }
    parts.push(toned(block(RING + 0.3, 0.42, DEPTH + 0.26, side * (OPEN + RING / 2 + 0.02), 0.09, 0, 0.05), 0.62));
  }
  const wedges = 9;
  for (let i = 0; i < wedges; i++) {
    const key = i === (wedges - 1) / 2;
    const gap = 0.012;
    const [a, b] = [(i / wedges) * Math.PI + gap, ((i + 1) / wedges) * Math.PI - gap];
    const outer = OPEN + RING + (key ? 0.13 : hash(i + 9) * 0.03);
    const s = new THREE.Shape();
    s.absarc(0, 0, outer, a, b, false);
    s.absarc(0, 0, OPEN + 0.02, b, a, true);
    s.closePath();
    const depth = DEPTH - 0.06 + (key ? 0.12 : hash(i + 19) * 0.04);
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.02, bevelOffset: -0.02, bevelSegments: 2, curveSegments: 5 });
    parts.push(toned(g.translate(0, SPRING, -depth / 2), key ? 1.12 : 0.8 + hash(i + 29) * 0.28));
  }
  return merged(parts);
}

/** The door that fills the arch: courses of dark bricks. Their corners go into the ring, so they need no cut. */
function doorBricks(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const h = 5.6 * U;
  const depth = 0.3;
  for (let row = 0; row * h < SPRING + OPEN; row++) {
    const top = (row + 1) * h - SPRING;
    const half = top > 0 ? Math.sqrt(Math.max(0, (OPEN + RING * 0.7) ** 2 - top * top)) : OPEN + 0.06;
    const w = OPEN;
    for (let x = -half + (row % 2 ? 0 : -w / 2); x < half; x += w) {
      const [from, to] = [Math.max(-half, x), Math.min(half, x + w)];
      if (to - from < 0.06) continue;
      const n = row * 13 + Math.round(x * 10);
      parts.push(
        toned(block(to - from - 0.03, h - 0.03, depth, (from + to) / 2, (row + 0.5) * h, DOOR_Z - depth / 2 - hash(n) * 0.025, 0.025), 0.75 + hash(n + 3) * 0.5),
      );
    }
  }
  return merged(parts);
}

/** The scanner's red line on the door, brightest at its lower edge, with the light it trails above it. */
function scanTexture(): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 4;
  canvas.height = 64;
  const g = canvas.getContext("2d")!;
  const fall = g.createLinearGradient(0, 0, 0, 64);
  fall.addColorStop(0, "#000");
  fall.addColorStop(0.86, "#3c3c3c");
  fall.addColorStop(0.9, "#fff");
  fall.addColorStop(1, "#fff");
  g.fillStyle = fall;
  g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(canvas);
}

/** What the three barriers share. */
function gateShapes(palette: Palette) {
  const tick = merged([
    rod(new THREE.Vector3(-0.2, 0, 0), new THREE.Vector3(-0.06, -0.15, 0), 0.036),
    new THREE.SphereGeometry(0.036, 8, 6).translate(-0.06, -0.15, 0),
    rod(new THREE.Vector3(-0.06, -0.15, 0), new THREE.Vector3(0.22, 0.16, 0), 0.036),
  ]);
  const paper = palette.paper.clone().multiplyScalar(0.9);
  const edge = palette.stone;
  return {
    arch: archStones(),
    door: doorBricks(),
    tick,
    cracks: () => [
      crackGeometry(DOOR_CRACK, 0.13, paper, edge),
      crackGeometry(DOOR_BRANCH_A, 0.08, paper, edge),
      crackGeometry(DOOR_BRANCH_B, 0.08, paper, edge),
      crackGeometry(ARCH_CRACK, 0.09, palette.night, palette.paper),
    ],
  };
}

/** What the station tells a barrier in each frame, from where its ghost is. */
export interface GateState {
  /** 0 away from it; 1 while its scanner reads the ghost in front of it. */
  scanned: number;
  /** How far the ghost has gone through it. */
  passed: number;
}

/**
 * The parts of the barriers that are the same for all of them. Made once by the station and given to each barrier.
 */
export function useGateParts() {
  const palette = usePalette();
  const parts = useMemo(() => {
    const grain = noiseTexture(128, 8, 11, 0.4);
    return {
      ...gateShapes(palette),
      grain,
      scan: scanTexture(),
      stones: new THREE.MeshStandardMaterial({
        color: palette.stone.clone().lerp(palette.paper, 0.3),
        emissive: palette.stone,
        emissiveIntensity: 0.05,
        vertexColors: true,
        map: grain,
        bumpMap: grain,
        bumpScale: 3,
        roughness: 0.92,
      }),
      bricks: new THREE.MeshStandardMaterial({ color: palette.carve.clone().lerp(palette.stone, 0.12), vertexColors: true, roughness: 0.85 }),
    };
  }, [palette]);
  useEffect(
    () => () => {
      for (const part of [parts.arch, parts.door, parts.tick, parts.grain, parts.scan, parts.stones, parts.bricks]) part.dispose();
    },
    [parts],
  );
  return parts;
}

/**
 * A barrier (BarrierScene.kt, gate): a brick door in a stone arch, with the lamp of its scanner on top. The lamp
 * shows the number of the barrier. When the ghost comes up to it, the lamp becomes an eye and a red line runs down the
 * door. The ghost does not open the barrier: it goes through it, the lamp turns to the signal, and the barrier cracks.
 */
export function Gate({
  x,
  number,
  state,
  parts,
}: {
  x: number;
  number: number;
  state: { current: GateState };
  parts: ReturnType<typeof useGateParts>;
}) {
  const palette = usePalette();
  const { ink } = useMaterials();
  const time = useSceneTime();
  const cracks = useMemo(() => parts.cracks(), [parts]);
  useEffect(() => () => cracks.forEach((c) => c.dispose()), [cracks]);
  const cracked = useRef<(THREE.Mesh | null)[]>([]);
  const lamp = useRef<THREE.Group>(null!);
  const face = useRef<THREE.MeshBasicMaterial>(null!);
  const label = useRef<{ fillOpacity: number } | null>(null);
  const eye = useRef<THREE.Group>(null!);
  const pupil = useRef<THREE.Mesh>(null!);
  const tick = useRef<THREE.Mesh>(null!);
  const line = useRef<THREE.Mesh>(null!);
  const lineLight = useRef<THREE.MeshBasicMaterial>(null!);
  const popped = useRef(-Infinity);
  const wasOpen = useRef(true);
  // An unlit lamp is a dull disc: lit from the front it would be the brightest thing of the scene.
  const dull = useMemo(() => palette.paper.clone().multiplyScalar(0.3), [palette]);

  useFrame(() => {
    const { scanned, passed } = state.current;
    const t = time.current;
    const open = passed > 0.5;
    if (open && !wasOpen.current) popped.current = t;
    wasOpen.current = open;
    const age = since(t, popped.current);
    lamp.current.scale.setScalar(open ? 1 + Math.exp(-age * 7) * Math.sin(age * 18) * 0.35 : 1);
    // It turns to the reader who looks back at it from the end of the route.
    lamp.current.rotation.y = arc.finale * 2;
    face.current.color.copy(dull).lerp(palette.signalGlow, smoothstep(0.46, 0.54, passed));
    const looks = open ? 0 : scanned;
    if (label.current) label.current.fillOpacity = open ? 0 : 1 - scanned;
    // The eye opens, blinks slowly and follows the ghost.
    eye.current.visible = looks > 0.01;
    eye.current.scale.set(looks, looks * (0.25 + 0.75 * Math.abs(Math.sin(t * 1.5 + number))), 1);
    pupil.current.position.x = -0.12 * (1 - passed * 2);
    tick.current.visible = open;
    line.current.visible = looks > 0.01;
    lineLight.current.opacity = looks;
    line.current.position.y = SPRING + OPEN - 0.3 - ((t * 1.5 + number * 0.8) % (SPRING + OPEN - 0.55));
    const branch = smoothstep(0.5, 1, passed);
    [smoothstep(0.1, 0.9, passed), branch, branch, smoothstep(0.6, 1, passed)].forEach((k, i) => growCrack(cracked.current[i]!, k));
  });

  return (
    // Turned to the ghost that comes and to the reader, so the opening shows and the road goes through it.
    <group position={[x, 0, 0]} rotation-y={-0.5} scale={SCALE}>
      <Shadow x={0} w={1.7} d={0.95} />
      <mesh geometry={parts.arch} material={parts.stones} />
      <mesh geometry={parts.door} material={parts.bricks} />
      {/* The mortar behind the bricks. */}
      <mesh position={[0, (SPRING + OPEN) / 2, DOOR_Z - 0.14]} material={ink}>
        <boxGeometry args={[OPEN * 2, SPRING + OPEN, 0.18]} />
      </mesh>
      {cracks.map((g, i) => (
        <mesh key={i} ref={(m) => void (cracked.current[i] = m)} geometry={g} position-z={i === 3 ? DEPTH / 2 + 0.07 : DOOR_Z + 0.02} userData={{ noShadow: true, leaves: true }}>
          <meshBasicMaterial vertexColors />
        </mesh>
      ))}
      <mesh ref={line} position-z={DOOR_Z + 0.03} userData={{ noShadow: true }}>
        <planeGeometry args={[OPEN * 2 - 0.02, 0.5]} />
        <meshBasicMaterial ref={lineLight} color={palette.dangerGlow} alphaMap={parts.scan} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      {/* The lamp: a drum on a short neck, its face in a rim. */}
      <mesh position={[0, GATE_H + 0.14, 0]} material={ink}>
        <cylinderGeometry args={[0.07, 0.12, 0.36, 10]} />
      </mesh>
      <group ref={lamp} position={[0, LAMP_Y, 0]}>
        <mesh rotation-x={Math.PI / 2} material={ink}>
          <cylinderGeometry args={[0.5, 0.42, 0.36, 32]} />
        </mesh>
        <mesh position={[0, 0, 0.18]} material={ink}>
          <torusGeometry args={[0.47, 0.05, 10, 40]} />
        </mesh>
        <mesh position={[0, 0, 0.185]} userData={{ noShadow: true, far: true }}>
          <circleGeometry args={[0.45, 40]} />
          <meshBasicMaterial ref={face} color={dull} />
        </mesh>
        <Text
          ref={(o: { fillOpacity: number } | null) => void (label.current = o)}
          font={FONT}
          fontSize={0.56}
          position={[0, 0, 0.2]}
          color={palette.night}
          anchorX="center"
          anchorY="middle"
        >
          {number}
        </Text>
        <group ref={eye} position={[0, 0, 0.2]} visible={false} userData={{ noShadow: true }}>
          <mesh>
            <ringGeometry args={[0.28, 0.35, 32]} />
            <meshBasicMaterial color={palette.dangerGlow} />
          </mesh>
          <mesh ref={pupil} position-z={0.005}>
            <circleGeometry args={[0.13, 24]} />
            <meshBasicMaterial color={palette.dangerGlow} />
          </mesh>
        </group>
        <mesh ref={tick} geometry={parts.tick} position={[0, 0, 0.2]} scale={[1.15, 1.15, 0.4]} visible={false} userData={{ noShadow: true }}>
          <meshBasicMaterial color={palette.night} />
        </mesh>
      </group>
    </group>
  );
}
