import { RoundedBox } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { openFace, type Bore } from "./Bore";
import { Shadow } from "./Ghost";
import { arc, hash, radialTexture, useMaterials, usePalette, useSceneTime, type Palette } from "./kit";
import { block, cord, merged, normalMap, rod, toned } from "./shapes";

/** One brick of the wall in the world, and the bricks and courses that its texture holds before it repeats. */
const BRICK_W = 2.2 / 3;
const BRICK_H = 0.3125;
const TILE = { bricks: 3, courses: 8, px: 768 };

/** The faces of the bricks: a tone for each, grain, and mortar set back between them. The heights give the relief. */
function brickMaps(palette: Palette) {
  const { px, bricks, courses } = TILE;
  const [w, h] = [px / bricks, px / courses];
  const sheet = () => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = px;
    return canvas.getContext("2d")!;
  };
  const tint = sheet();
  const height = sheet();
  tint.fillStyle = `#${palette.carve.getHexString()}`;
  tint.fillRect(0, 0, px, px);
  height.fillStyle = "#000";
  height.fillRect(0, 0, px, px);
  const low = palette.stone.clone();
  const high = palette.paper.clone();
  for (let r = 0; r < courses; r++) {
    for (let k = -1; k < bricks; k++) {
      const n = r * 11 + ((k + bricks) % bricks) * 3;
      const x = (k + (r % 2 ? 0.5 : 0)) * w;
      const y = r * h;
      const joint = 7;
      const tone = low.clone().lerp(high, 0.35 + hash(n) * 0.6).multiplyScalar(0.62 + hash(n + 5) * 0.3);
      // Copies on both sides, so a brick that runs over the edge of the tile meets its other half.
      for (const dx of [0, px]) {
        // From the joint up to the face in a few steps: a worn edge, not a cut one.
        for (let e = 0; e < 5; e++) {
          const v = Math.round(110 + e * 26 + hash(n + 7) * 24);
          height.fillStyle = `rgb(${v},${v},${v})`;
          height.beginPath();
          height.roundRect(x + dx + joint + e * 2 - 5, y + joint + e * 2 - 5, w - 2 * joint - e * 4 + 10, h - 2 * joint - e * 4 + 10, 9);
          height.fill();
        }
        tint.fillStyle = `#${tone.getHexString()}`;
        tint.beginPath();
        tint.roundRect(x + dx + 4, y + 4, w - 8, h - 8, 7);
        tint.fill();
        // Pits and stains.
        for (let i = 0; i < 26; i++) {
          const [px0, py0, pr] = [hash(n * 31 + i) * (w - 24) + 12, hash(n * 37 + i) * (h - 24) + 12, 1 + hash(n * 41 + i) ** 3 * 9];
          tint.globalAlpha = 0.16;
          tint.fillStyle = `#${palette.ink.getHexString()}`;
          tint.beginPath();
          tint.ellipse(x + dx + px0, y + py0, pr * 1.5, pr, hash(i) * 3, 0, Math.PI * 2);
          tint.fill();
          tint.globalAlpha = 1;
          height.globalAlpha = 0.22;
          height.fillStyle = "#000";
          height.beginPath();
          height.ellipse(x + dx + px0, y + py0, pr * 1.3, pr * 0.9, hash(i) * 3, 0, Math.PI * 2);
          height.fill();
          height.globalAlpha = 1;
        }
      }
    }
  }
  const map = new THREE.CanvasTexture(tint.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return { map, normal: normalMap(height.canvas, 2.4) };
}

/** Lays the brick texture on a box at its true size, from the top down, whatever the box measures. */
function brickUv(g: THREE.BufferGeometry, top: number): THREE.BufferGeometry {
  const at = g.getAttribute("position");
  const n = g.getAttribute("normal");
  const uv = g.getAttribute("uv");
  for (let i = 0; i < at.count; i++) {
    const side = Math.abs(n.getX(i)) > 0.5;
    uv.setXY(i, (side ? at.getZ(i) : at.getX(i)) / (BRICK_W * TILE.bricks) + 0.5, (at.getY(i) - top) / (BRICK_H * TILE.courses));
  }
  return g;
}

/** The wall itself: the shaft, a wider foot, and bricks that stand out of the faces and break the corners. */
function wallShape(w: number, h: number, d: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(w, h + 0.2, d).translate(0, h / 2 - 0.1, 0)];
  parts.push(block(w + 0.24, 0.62, d + 0.24, 0, 0.1, 0, 0.05));
  parts.push(block(w + 0.14, BRICK_H * 0.96, d + 0.14, 0, h - BRICK_H / 2, 0, 0.03));
  const courses = Math.floor(h / BRICK_H);
  for (let i = 0; i < 26; i++) {
    const course = 2 + Math.floor(hash(i + 70) * (courses - 4));
    const shift = course % 2 ? 0.5 : 0;
    const k = Math.floor(hash(i + 90) * 3);
    const y = h - (course + 0.5) * BRICK_H;
    const out = 0.03 + hash(i + 30) * 0.035;
    // Every third one is at a corner, so the edge of the wall is not a ruled line.
    if (i % 3 === 0) {
      const [sx, sz] = [hash(i + 11) > 0.5 ? 1 : -1, 1];
      parts.push(block(BRICK_W / 2, BRICK_H * 0.9, BRICK_W / 2, sx * (w / 2 - BRICK_W / 4 + out), y, sz * (d / 2 - BRICK_W / 4 + out), 0.025));
    } else {
      const x = -w / 2 + (k + shift + 0.5) * BRICK_W;
      if (x + BRICK_W / 2 > w / 2) continue;
      parts.push(block(BRICK_W * 0.95, BRICK_H * 0.9, 0.3, x, y, d / 2 - 0.15 + out, 0.025));
    }
  }
  return brickUv(merged(parts), h);
}

/** The wire over the coping: iron pickets that lean out to the front, a coil between them, and its barbs. */
function wireShape(w: number, d: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const [r, y, z] = [0.36, 0.62, d / 2 - 0.42];
  for (const x of [-w / 2 + 0.08, 0, w / 2 - 0.08]) {
    parts.push(rod(new THREE.Vector3(x, 0, z - 0.2), new THREE.Vector3(x, y + 0.42, z + 0.1), 0.035));
  }
  for (const dy of [-0.12, 0.3]) parts.push(rod(new THREE.Vector3(-w / 2, y + dy, z), new THREE.Vector3(w / 2, y + dy, z), 0.014, 4));
  const turns = 6;
  const at = (i: number, n: number) => {
    const a = (i / n) * Math.PI * 2 * turns;
    return new THREE.Vector3(-w / 2 + (i / n) * w, y + Math.sin(a) * r, z + Math.cos(a) * r);
  };
  parts.push(cord(Array.from({ length: 97 }, (_, i) => at(i, 96)), 0.02, 240, 5));
  for (let i = 0; i < 40; i++) {
    const p = at(i + 0.5, 40);
    // Two short spikes across each other.
    for (const turn of [0.6, 2.2]) {
      const s = new THREE.Vector3(Math.cos(turn + i), Math.sin(turn + i), Math.sin(i * 1.7) * 0.6).multiplyScalar(0.085);
      parts.push(rod(p.clone().sub(s), p.clone().add(s), 0.011, 3));
    }
  }
  return merged(parts);
}

let bricks: ReturnType<typeof brickMaps> | undefined;

/** A brick tower, as the wall of the app's Wall and Connect scenes, with a coping and wire on its top. */
export function BrickTower({ x, w = 2.2, h = 7.5, d = 2.2, bore }: { x: number; w?: number; h?: number; d?: number; bore?: Bore }) {
  const palette = usePalette();
  const { ink, stone } = useMaterials();
  // The two walls of the route share one drawing of the bricks.
  const maps = (bricks ??= brickMaps(palette));
  const shapes = useMemo(() => ({ wall: wallShape(w, h, d), wire: wireShape(w, d) }), [w, h, d]);
  useEffect(() => () => (shapes.wall.dispose(), shapes.wire.dispose()), [shapes]);
  // The wall that the camera rides through opens on the way in.
  const face = useCallback((m: THREE.MeshStandardMaterial | null) => void (m && bore && openFace(m, bore, palette)), [bore, palette]);
  return (
    <group position={[x, 0, 0]}>
      <Shadow x={0} w={w * 0.75} d={d * 0.6} />
      <mesh geometry={shapes.wall}>
        <meshStandardMaterial ref={face} map={maps.map} normalMap={maps.normal} emissive={palette.paper} emissiveMap={maps.map} emissiveIntensity={0.05} roughness={0.95} />
      </mesh>
      {/* The coping, and the wire along it. */}
      <RoundedBox args={[w + 0.34, 0.24, d + 0.34]} radius={0.05} smoothness={2} position={[0, h + 0.11, 0]} material={stone} />
      <mesh geometry={shapes.wire} position={[0, h + 0.2, 0]} material={ink} />
    </group>
  );
}

let grid: THREE.BufferGeometry | undefined;
/** The six meridians and five parallels of the globe as one geometry, shared by every globe: one draw, not eleven. */
function globeGrid(): THREE.BufferGeometry {
  if (grid) return grid;
  const rings = [
    ...Array.from({ length: 6 }, (_, i) =>
      new THREE.TorusGeometry(1.105, 0.012, 4, 64).rotateY((i * Math.PI) / 6),
    ),
    ...[-0.85, -0.45, 0, 0.45, 0.85].map((y) =>
      new THREE.TorusGeometry(Math.sqrt(1.105 ** 2 - y * y), 0.012, 4, 64).rotateX(Math.PI / 2).translate(0, y, 0),
    ),
  ];
  grid = mergeGeometries(rings)!;
  rings.forEach((r) => r.dispose());
  return grid;
}

/** The stand of the globe: a foot, a neck, and the arm that holds the axis at both ends. */
function standShape(): THREE.BufferGeometry {
  return merged([
    new THREE.CylinderGeometry(0.62, 0.78, 0.1, 32).translate(0, 0.05, 0),
    new THREE.CylinderGeometry(0.24, 0.58, 0.12, 32).translate(0, 0.16, 0),
    new THREE.CylinderGeometry(0.075, 0.12, 0.86, 12).translate(0, 0.62, 0),
    // Half a ring from pole to pole, on the side that the axis leans to.
    new THREE.TorusGeometry(1.3, 0.05, 10, 48, Math.PI).rotateZ(-Math.PI / 2 - 0.41).translate(0, 2.4, 0),
    ...[1, -1].map((side) => new THREE.CylinderGeometry(0.05, 0.05, 0.26, 10).translate(0, side * 1.2, 0).rotateZ(-0.41).translate(0, 2.4, 0)),
  ]);
}

let stand: THREE.BufferGeometry | undefined;

/** The open internet: a globe on a stand, as in the app. It takes the tint of the signal when the tunnel is there. */
export function Globe({ x, scale = 1 }: { x: number; scale?: number }) {
  const palette = usePalette();
  const { ink } = useMaterials();
  const time = useSceneTime();
  const lines = useRef<THREE.Mesh>(null!);
  const ball = useRef<THREE.MeshStandardMaterial>(null!);
  useFrame(() => {
    // The globe turns slowly, as the app's does.
    lines.current.rotation.y = time.current * 0.45;
    ball.current.color.copy(palette.paper).lerp(palette.signal, 0.1 + 0.25 * arc.signal);
    ball.current.emissive.copy(palette.paper).lerp(palette.signal, 0.1 + 0.7 * arc.signal);
    ball.current.emissiveIntensity = 0.2 + 0.14 * arc.signal;
  });
  return (
    // The ball's moon shadow is a hard dark disc that reads as a pit, so the globe casts none and stands on a soft one.
    <group position={[x, 0, 0]} scale={scale} userData={{ noCast: true }}>
      <Shadow x={0} w={1.5} d={0.6} />
      <mesh position={[0, 2.4, 0]}>
        <sphereGeometry args={[1.1, 48, 32]} />
        <meshStandardMaterial ref={ball} color={palette.paper} roughness={0.6} />
      </mesh>
      {/* The axis leans, as a desk globe's does; the grid turns about it. */}
      <group position={[0, 2.4, 0]} rotation-z={-0.41}>
        <mesh ref={lines} geometry={globeGrid()} material={ink} />
      </group>
      <mesh geometry={(stand ??= standShape())} material={ink} />
    </group>
  );
}

/** The device: an ink phone with a screen. Children sit on its screen. */
export function Phone({ x, h = 3.2, children }: { x: number; h?: number; children?: React.ReactNode }) {
  const palette = usePalette();
  const { ink } = useMaterials();
  const w = h * 0.55;
  return (
    <group position={[x, 0, 0]}>
      <Shadow x={0} w={w * 0.72} d={0.5} />
      <RoundedBox args={[w, h, 0.4]} radius={0.22} position={[0, h / 2 + 0.05, 0]} material={ink} />
      {/* The screen: a shade lighter than the body, set in from its edge. */}
      <RoundedBox args={[w - 0.2, h - 0.3, 0.02]} radius={0.01} position={[0, h / 2 + 0.05, 0.2]}>
        {/* Matt enough that a light in front of it is a glow on the glass, not a spot beside what the screen shows. */}
        <meshStandardMaterial color={palette.carve} roughness={0.62} />
      </RoundedBox>
      {/* The camera in the screen, and the button on the side. */}
      <mesh position={[0, h - 0.24, 0.215]}>
        <circleGeometry args={[0.045, 16]} />
        <meshBasicMaterial color={palette.ink} />
      </mesh>
      <mesh position={[w / 2, h * 0.68, 0]} material={ink}>
        <boxGeometry args={[0.06, h * 0.13, 0.12]} />
      </mesh>
      <group position={[0, h / 2 + 0.05, 0.22]}>{children}</group>
    </group>
  );
}

/** A small app mark: a rounded tile in the mid tone, as the apps of the Wall scene. */
export function AppMark({ position, glyph = 0 }: { position: [number, number, number]; glyph?: number }) {
  const palette = usePalette();
  // Unlit, as the text of the board: a sign must read on a tile that faces away from the moon.
  const paper = <meshBasicMaterial color={palette.paper} />;
  // The sign on the tile, as the apps of the app's scene carry one: a bubble, a play mark, a ring, a letter, a star.
  const signs = [
    <mesh key="bubble">
      <circleGeometry args={[0.19, 24]} />
      {paper}
    </mesh>,
    <mesh key="play" rotation-z={-Math.PI / 2}>
      <circleGeometry args={[0.21, 3]} />
      {paper}
    </mesh>,
    <mesh key="ring">
      <ringGeometry args={[0.11, 0.2, 24]} />
      {paper}
    </mesh>,
    <mesh key="letter">
      <planeGeometry args={[0.38, 0.26]} />
      {paper}
    </mesh>,
    <mesh key="star" rotation-z={Math.PI / 4}>
      <circleGeometry args={[0.21, 4]} />
      {paper}
    </mesh>,
  ];
  return (
    <group position={position}>
      <RoundedBox args={[0.7, 0.7, 0.2]} radius={0.12}>
        <meshStandardMaterial color={palette.mid} roughness={0.6} />
      </RoundedBox>
      <group position={[0, 0, 0.115]}>{signs[glyph % signs.length]}</group>
    </group>
  );
}

/**
 * The key of the tunnel, as it shows on the device's screen (ConnectScene.kt): a bow, a shaft and two teeth. The
 * station gives the material, so it can light the key and let it breathe.
 */
export function Key({ material }: { material: THREE.Material }) {
  return (
    <group>
      <mesh position={[-0.2, 0, 0]} material={material}>
        <ringGeometry args={[0.09, 0.17, 28]} />
      </mesh>
      <mesh position={[0.15, 0, 0]} material={material}>
        <planeGeometry args={[0.4, 0.07]} />
      </mesh>
      {[0.2, 0.31].map((x) => (
        <mesh key={x} position={[x, -0.09, 0]} material={material}>
          <planeGeometry args={[0.07, 0.13]} />
        </mesh>
      ))}
    </group>
  );
}

/** The sealed name the ghost carries over its head (CheckpointScene.kt, card): a paper card with a padlock. It floats in
 * front of the stamp's path, so the stamp comes down behind it.
 */
export function SealedName() {
  const { ink, paper } = useMaterials();
  return (
    <group position={[0, 3.4, 0.9]} rotation-z={-0.06}>
      <RoundedBox args={[1.9, 0.62, 0.1]} radius={0.05} material={paper} />
      <mesh position={[-0.66, -0.06, 0.07]} material={ink}>
        <boxGeometry args={[0.28, 0.22, 0.08]} />
      </mesh>
      <mesh position={[-0.66, 0.07, 0.07]} material={ink}>
        <torusGeometry args={[0.09, 0.028, 6, 16]} />
      </mesh>
      {[
        [0.22, 0.09, 1],
        [0.07, -0.1, 0.7],
      ].map(([px, py, len]) => (
        <mesh key={py} position={[px!, py!, 0.06]} material={ink}>
          <boxGeometry args={[len!, 0.07, 0.02]} />
        </mesh>
      ))}
    </group>
  );
}

/** The lens the ghost takes along the line (TroubleScene.kt): a ring with a faint glass, on a short handle. */
export function Lens() {
  const palette = usePalette();
  const { ink } = useMaterials();
  const glass = useMemo(() => glassMaterial(palette.paper, 0.03, 0.34), [palette]);
  useEffect(() => () => glass.dispose(), [glass]);
  return (
    <group position={[-1.6, -1.2, 0.3]}>
      <mesh material={ink}>
        <torusGeometry args={[0.9, 0.07, 12, 64]} />
      </mesh>
      {/* A lens is thick in the middle, so its edge catches the light. */}
      <mesh material={glass} scale={[0.88, 0.88, 0.3]} userData={{ noShadow: true }}>
        <sphereGeometry args={[1, 48, 24]} />
      </mesh>
      <mesh position={[0.9, 0.9, 0]} rotation-z={-Math.PI / 4} material={ink}>
        <cylinderGeometry args={[0.07, 0.07, 0.75, 8]} />
      </mesh>
    </group>
  );
}

/**
 * The lantern of the night watch (NightScene.kt): it hangs from a short pole at the ghost's side and swings a
 * little. Its light is the signal.
 */
export function Lantern() {
  const palette = usePalette();
  const { ink } = useMaterials();
  const time = useSceneTime();
  const lamp = useRef<THREE.Group>(null!);
  useFrame(() => void (lamp.current.rotation.z = Math.sin(time.current * 2.6) * 0.16));
  return (
    <group position={[1.0, 2.05, 0.45]}>
      <mesh position={[0.4, 0.1, 0]} rotation-z={-Math.PI / 2 + 0.25} material={ink}>
        <cylinderGeometry args={[0.03, 0.03, 0.85, 6]} />
      </mesh>
      <group ref={lamp} position={[0.8, 0.2, 0]}>
        <mesh position={[0, -0.14, 0]} material={ink}>
          <cylinderGeometry args={[0.012, 0.012, 0.28, 4]} />
        </mesh>
        <mesh position={[0, -0.2, 0]} rotation-y={Math.PI / 2} material={ink}>
          <torusGeometry args={[0.05, 0.014, 6, 16]} />
        </mesh>
        {/* The roof, square with the lamp, and the four bars of its cage. */}
        <mesh position={[0, -0.3, 0]} rotation-y={Math.PI / 4} material={ink}>
          <coneGeometry args={[0.29, 0.14, 4]} />
        </mesh>
        {[-1, 1].flatMap((sx) =>
          [-1, 1].map((sz) => (
            <mesh key={`${sx}${sz}`} position={[sx * 0.17, -0.6, sz * 0.17]} material={ink}>
              <boxGeometry args={[0.035, 0.5, 0.035]} />
            </mesh>
          )),
        )}
        <mesh position={[0, -0.6, 0]}>
          <boxGeometry args={[0.32, 0.46, 0.32]} />
          <meshBasicMaterial color={palette.signalGlow} />
        </mesh>
        <mesh position={[0, -0.86, 0]} material={ink}>
          <boxGeometry args={[0.4, 0.06, 0.4]} />
        </mesh>
        <pointLight position={[0, -0.6, 0.3]} color={palette.signal} intensity={18} distance={8} decay={1.6} />
      </group>
    </group>
  );
}

/** The iron of a lamp post: a foot, a post that narrows, a cross arm, and the collar, the cage and the cap of its lamp. */
function postShape(): THREE.BufferGeometry {
  const y = LAMP_Y;
  const cage = [0, 1, 2].map((i) => new THREE.TorusGeometry(0.285, 0.013, 5, 40).rotateY((i * Math.PI) / 3).translate(0, y, 0));
  return merged([
    new THREE.CylinderGeometry(0.17, 0.26, 0.16, 16).translate(0, 0.04, 0),
    new THREE.CylinderGeometry(0.1, 0.15, 0.22, 16).translate(0, 0.2, 0),
    new THREE.CylinderGeometry(0.05, 0.08, y - 0.5, 12).translate(0, (y - 0.5) / 2 + 0.2, 0),
    rod(new THREE.Vector3(-0.34, y - 0.46, 0), new THREE.Vector3(0.34, y - 0.46, 0), 0.03, 8),
    ...[-0.34, 0.34].map((x) => new THREE.SphereGeometry(0.05, 10, 8).translate(x, y - 0.46, 0)),
    new THREE.CylinderGeometry(0.16, 0.09, 0.14, 16).translate(0, y - 0.29, 0),
    ...cage,
    new THREE.TorusGeometry(0.285, 0.013, 5, 40).rotateX(Math.PI / 2).translate(0, y, 0),
    new THREE.ConeGeometry(0.2, 0.13, 16).translate(0, y + 0.31, 0),
    new THREE.SphereGeometry(0.035, 8, 6).translate(0, y + 0.39, 0),
  ]);
}

/** The height of the lamp of a post, and of the cable that hangs from its collar. */
export const LAMP_Y = 2.8;
export const CABLE_Y = LAMP_Y - 0.32;

let postIron: THREE.BufferGeometry | undefined;
let halo: THREE.Texture | undefined;

/** What the station lights in a lamp: `light` takes the colour and how far the lamp is on. */
export interface LampLight {
  light: (color: THREE.Color, on: number) => void;
}

/** A post of the line with its lamp (TroubleScene.kt, post): a bulb with a light in it, in a cage, and a halo when it is on. */
export function LampPost({ x, lamp }: { x: number; lamp: (l: LampLight | null) => void }) {
  const palette = usePalette();
  const { ink } = useMaterials();
  const core = useRef<THREE.MeshBasicMaterial>(null!);
  const glow = useRef<THREE.MeshBasicMaterial>(null!);
  const glass = useMemo(() => glassMaterial(palette.nightLight.clone(), 0.04, 0.5), [palette]);
  useEffect(() => () => glass.dispose(), [glass]);
  useEffect(() => {
    lamp({
      light: (color, on) => {
        core.current.color.copy(palette.ink).lerp(color, on);
        (glass.uniforms.tint!.value as THREE.Color).copy(palette.nightLight).multiplyScalar(0.5).lerp(color, on);
        glow.current.color.copy(color);
        glow.current.opacity = 0.22 * on;
      },
    });
    return () => lamp(null);
  }, [lamp, glass, palette]);
  return (
    <group position={[x, 0, 0]}>
      <Shadow x={0} w={0.42} d={0.24} />
      <mesh geometry={(postIron ??= postShape())} material={ink} />
      <group position={[0, LAMP_Y, 0]} userData={{ noShadow: true }}>
        <mesh>
          <sphereGeometry args={[0.15, 20, 14]} />
          <meshBasicMaterial ref={core} color={palette.ink} />
        </mesh>
        <mesh material={glass}>
          <sphereGeometry args={[0.265, 28, 20]} />
        </mesh>
        <mesh position-z={-0.1} scale={2.2}>
          <planeGeometry />
          <meshBasicMaterial ref={glow} map={(halo ??= radialTexture())} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
        </mesh>
      </group>
    </group>
  );
}

/**
 * Glass: clear where the eye looks through its wall, and as bright as `edge` where it looks along it. It thins out right
 * at the eye, so a camera goes through it without a cut. The product of
 * two unit vectors can round to over 1, and a power of a negative number is undefined, so the rim stops at zero.
 */
export function glassMaterial(tint: THREE.Color, clear: number, edge: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { tint: { value: tint }, share: { value: new THREE.Vector2(clear, edge) } },
    vertexShader:
      "varying vec3 vN; varying vec3 vV; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }",
    fragmentShader:
      "uniform vec3 tint; uniform vec2 share; varying vec3 vN; varying vec3 vV; void main() { float rim = pow(max(0.0, 1.0 - abs(dot(normalize(vN), normalize(vV)))), 2.0); gl_FragColor = vec4(tint, mix(share.x, share.y, rim) * smoothstep(0.2, 1.6, length(vV)));\n#include <colorspace_fragment>\n}",
  });
}

/** The size of the crate, and the thickness of its boards. */
export const CRATE = { w: 2.2, h: 1.5, d: 1.8, board: 0.09 };

/** The crate as a real box: boards on four sides and a floor, open at the top, with the iron that holds it. */
function crateShapes() {
  const { w, h, d, board: b } = CRATE;
  const wood: THREE.BufferGeometry[] = [];
  const iron: THREE.BufferGeometry[] = [];
  const lid: THREE.BufferGeometry[] = [];
  const tone = (n: number) => 0.72 + hash(n + 300) * 0.4;
  wood.push(toned(block(w - 2 * b, b, d - 2 * b, 0, 0.1, 0, 0.01), 0.5));
  for (const side of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      const bw = w / 4;
      wood.push(toned(block(bw - 0.02, h - hash(i + side * 9) * 0.025, b, (i - 1.5) * bw, h / 2, side * (d / 2 - b / 2), 0.018), tone(i + side * 7)));
    }
    for (let i = 0; i < 3; i++) {
      const bd = (d - 2 * b) / 3;
      wood.push(toned(block(b, h - 0.01, bd - 0.02, side * (w / 2 - b / 2), h / 2, (i - 1) * bd, 0.018), tone(i + side * 17)));
    }
    // Two bands around the box, and the angle irons of its corners.
    for (const y of [0.3, 1.06]) {
      iron.push(block(w + 0.05, 0.13, 0.035, 0, y, side * (d / 2 + 0.008), 0.01));
      iron.push(block(0.035, 0.13, d + 0.05, side * (w / 2 + 0.008), y, 0, 0.01));
      for (let i = 0; i < 4; i++) iron.push(new THREE.SphereGeometry(0.026, 8, 6).translate((i - 1.5) * (w / 4), y, side * (d / 2 + 0.028)));
    }
    for (const sz of [-1, 1]) {
      iron.push(block(0.15, h, 0.035, side * (w / 2 - 0.05), h / 2, sz * (d / 2 + 0.012), 0.01));
      iron.push(block(0.035, h, 0.15, side * (w / 2 + 0.012), h / 2, sz * (d / 2 - 0.05), 0.01));
    }
  }
  // The lid, from its hinge at x = 0: boards along it, and two battens across them.
  const lw = w + 0.1;
  for (let i = 0; i < 4; i++) {
    const bd = (d + 0.12) / 4;
    lid.push(toned(block(lw, 0.09, bd - 0.02, lw / 2 - 0.05, 0.05, (i - 1.5) * bd, 0.018), tone(i + 40)));
  }
  for (const x of [0.35, lw - 0.45]) lid.push(toned(block(0.16, 0.05, d - 0.3, x, 0.12, 0, 0.012), 0.6));
  return { wood: merged(wood), iron: merged(iron), lid: merged(lid) };
}

/** The crate of the relay (ReadyScene.kt, crate). The station turns the lid about the top edge away from the device. */
export function Crate({ x, lid }: { x: number; lid: React.Ref<THREE.Group> }) {
  const palette = usePalette();
  const { ink } = useMaterials();
  const shapes = useMemo(() => crateShapes(), []);
  const boards = useMemo(
    () => new THREE.MeshStandardMaterial({ color: palette.stone, emissive: palette.stone, emissiveIntensity: 0.05, vertexColors: true, roughness: 0.88 }),
    [palette],
  );
  useEffect(() => () => (Object.values(shapes).forEach((g) => g.dispose()), boards.dispose()), [shapes, boards]);
  return (
    <group position={[x, 0, 0]}>
      <Shadow x={0} w={1.55} d={1.15} />
      <mesh geometry={shapes.wood} material={boards} />
      <mesh geometry={shapes.iron} material={ink} />
      <group ref={lid} position={[-CRATE.w / 2, CRATE.h, 0]}>
        <mesh geometry={shapes.lid} material={boards} />
      </group>
    </group>
  );
}
