import { RoundedBox, Text } from "@react-three/drei";
import { useFrame, type RootState } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { useReducedMotion } from "~/lib/environment";
import { CHAPTERS } from "~/story/chapters";
import { Ghost, Shadow, useGhostState } from "./Ghost";
import { hash, smoothstep, useChapter, useMaterials, usePalette } from "./kit";
import { ride } from "./ride";
import { FONT, graniteGrain } from "./Tomb";

/**
 * The one request that the story follows. It leaves the first grave as a plain packet, dies at the wall, is found
 * again at the break, and gets through as a ghost. All of it is a function of the scroll position, never of the
 * clock, so it plays backwards and a shared address opens it in the right state.
 */

/** The name that the request asks for, wherever the story writes it. */
export const REQUEST = "EXAMPLE.ORG";

const at = (id: string) => CHAPTERS.findIndex((c) => c.id === id);
const [WALL, CONNECT] = [at("wall"), at("connect")];

/** Where the request is on the story line. Under reduced motion each beat stands at its end, with nothing on the way. */
export function useRequestLine(): () => number {
  const chapter = useChapter();
  const still = useReducedMotion();
  return () => {
    const c = chapter.current;
    if (!still) return c;
    if (c < WALL - 0.4) return 0;
    if (c < WALL - 0.05) return WALL - 0.3;
    if (c < WALL + 1) return WALL + 1;
    // It is in the tunnel as soon as the tunnel is there, and at the globe when the globe comes into the frame.
    if (c >= CONNECT && c < CONNECT + 1) return CONNECT + (c < CONNECT + 0.4 ? 0 : c < CONNECT + 0.62 ? 0.5 : 1);
    return c;
  };
}

/** The beat at the wall, each part 0..1. `lock` holds the scanner on the request; `clear` lets the rest of the wall go on. */
export function wallBeat(c: number) {
  const p = c - WALL;
  const clear = smoothstep(0.54, 0.62, p);
  return {
    lock: smoothstep(0.22, 0.27, p) * (1 - clear),
    caught: smoothstep(0.33, 0.38, p),
    broken: Math.min(1, Math.max(0, (p - 0.39) / 0.11)),
    stone: smoothstep(0.44, 0.53, p),
    clear,
  };
}

/** How far along the tunnel the request is, 0..1. It stops short of the end, at the edge of the globe. */
export function tunnelRide(c: number): number {
  return 0.9 * smoothstep(0.34, 0.82, c - CONNECT);
}

export interface TagState {
  /** 0 is gone, 1 is there. */
  shown: number;
  /** -1 is the danger, 1 is the signal, 0 is the plain plate. */
  tone: number;
}

/** The plate with the name of the request, upright whatever the packet under it does. */
export function NameTag({
  tag,
  position = [0, 0, 0],
}: {
  tag: { current: TagState };
  position?: [number, number, number];
}) {
  const palette = usePalette();
  const group = useRef<THREE.Group>(null!);
  const plate = useRef<THREE.MeshStandardMaterial>(null!);
  const ink = useMemo(() => new THREE.Color(), []);
  useFrame(() => {
    const { shown, tone } = tag.current;
    group.current.visible = shown > 0.01;
    group.current.scale.setScalar(Math.max(shown, 0.01));
    plate.current.color.copy(palette.paper).lerp(tone < 0 ? palette.danger : palette.signal, Math.abs(tone));
    plate.current.emissive.copy(plate.current.color);
    // Dark on the plain plate and on the signal, light on the darker red.
    ink.copy(palette.night).lerp(palette.nightLight, Math.max(0, -tone));
  });
  return (
    <group ref={group} position={position} userData={{ noShadow: true }}>
      <RoundedBox args={[2.5, 0.5, 0.08]} radius={0.04}>
        <meshStandardMaterial ref={plate} emissiveIntensity={0.45} roughness={0.8} />
      </RoundedBox>
      <Text font={FONT} fontSize={0.33} letterSpacing={0.02} color={ink} position={[0, 0, 0.05]} anchorX="center" anchorY="middle">
        {REQUEST}
      </Text>
    </group>
  );
}

const STONE_W = 2.3;
const STONE_H = 1.5;
const STONE_D = 0.3;
/** Low enough that the name in the packets that stop behind it shows over it. */
const STONE_SCALE = 0.8;

/** A small stone with the name of the request on it: the arch of the first grave, for one packet. */
function NameStone() {
  const palette = usePalette();
  const geometry = useMemo(() => {
    const r = 0.62;
    const s = new THREE.Shape();
    s.moveTo(-STONE_W / 2, -0.2);
    s.lineTo(-STONE_W / 2, STONE_H - r);
    s.quadraticCurveTo(-STONE_W / 2, STONE_H, -STONE_W / 2 + r * 1.3, STONE_H);
    s.lineTo(STONE_W / 2 - r * 1.3, STONE_H);
    s.quadraticCurveTo(STONE_W / 2, STONE_H, STONE_W / 2, STONE_H - r);
    s.lineTo(STONE_W / 2, -0.2);
    s.closePath();
    const bevel = 0.04;
    return new THREE.ExtrudeGeometry(s, {
      depth: STONE_D - bevel * 2,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments: 2,
      curveSegments: 16,
    }).translate(0, 0, -STONE_D / 2 + bevel);
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const grain = graniteGrain();
  return (
    <>
      <mesh geometry={geometry}>
        <meshStandardMaterial color={palette.stone} map={grain} bumpMap={grain} bumpScale={4} roughness={0.92} />
      </mesh>
      <Text font={FONT} fontSize={0.3} color={palette.nightLight} position={[0, 0.78, STONE_D / 2 + 0.01]} anchorX="center" anchorY="middle">
        {REQUEST}
      </Text>
      <mesh position={[0, 0.46, STONE_D / 2 + 0.005]} userData={{ noShadow: true }}>
        <planeGeometry args={[0.7, 0.04]} />
        <meshBasicMaterial color={palette.nightLight} />
      </mesh>
    </>
  );
}

/** The packet breaks into this many parts along each side. */
const SPLIT = 3;
const PIECES = SPLIT ** 3;
/** Where the packet starts, beside the first grave, and the lane it rolls in from there to the wall. */
const START_X = CHAPTERS[0]!.station + 2.1;
const [LANE_GRAVE, LANE_WALL] = [2.2, 2];

const matrix = new THREE.Matrix4();
const spin = new THREE.Quaternion();
const turn = new THREE.Euler();
const spot = new THREE.Vector3();
const size = new THREE.Vector3();

/** Piece `i` of a packet that broke `t` seconds ago, around the middle of the packet `side` wide, standing on the ground. */
function placePiece(mesh: THREE.InstancedMesh, i: number, t: number, side: number): void {
  const half = (SPLIT - 1) / 2;
  const ix = (i % SPLIT) - half;
  const iy = (Math.floor(i / SPLIT) % SPLIT) - half;
  const iz = Math.floor(i / SPLIT ** 2) - half;
  const step = side / SPLIT;
  // The wall is on the right, so the pieces go left and toward the viewer more than they go right.
  const vx = ix * 1.1 - 0.2 + (hash(i + 1) - 0.5) * 1.6;
  const vz = iz * 0.7 + 0.5 + (hash(i + 31) - 0.5) * 0.8;
  const vy = 1.2 + iy * 0.8 + hash(i + 61) * 1.8;
  const floor = step * 0.4;
  const y0 = side / 2 + iy * step;
  // A piece stops where it meets the ground.
  const land = (vy + Math.sqrt(vy * vy + 18 * Math.max(0, y0 - floor))) / 9;
  const s = Math.min(t, land);
  spot.set(ix * step + vx * s, Math.max(floor, y0 + vy * s - 4.5 * s * s), iz * step + vz * s);
  spin.setFromEuler(turn.set(s * 7 * (hash(i + 91) - 0.5), s * 7 * (hash(i + 121) - 0.5), s * 9 * (hash(i + 151) - 0.5)));
  // Most of the pieces thin out on the ground; a few stay as embers at the stone.
  const left = i % 4 === 0 ? 0.75 : 0;
  mesh.setMatrixAt(i, matrix.compose(spot, spin, size.setScalar(step * (1 - (1 - left) * smoothstep(0.6, 1.1, t)))));
}

/**
 * The plain packet from the first grave to the wall at `wallX`: it rolls along with the camera and stops at `stopX`.
 * The scanner holds it, it turns to the danger colour and breaks, and a stone with its name rises there.
 */
export function PlainRequest({ stopX, wallX, side }: { stopX: number; wallX: number; side: number }) {
  const palette = usePalette();
  const { ink } = useMaterials();
  const line = useRequestLine();
  const still = useReducedMotion();
  // The quarter turns to the wall: a whole number, so it stops flat.
  const turns = Math.round((stopX - START_X) / side);
  const packet = useRef<THREE.Group>(null!);
  const cube = useRef<THREE.Group>(null!);
  const pieces = useRef<THREE.InstancedMesh>(null!);
  const stone = useRef<THREE.Group>(null!);
  const sign = useRef<THREE.Group>(null!);
  const signText = useRef<{ fillOpacity: number } | null>(null);
  const tag = useRef<TagState>({ shown: 0, tone: 0 });
  const drawn = useRef(-1);
  const paint = useMemo(() => new THREE.MeshStandardMaterial({ roughness: 0.8 }), []);
  useEffect(() => () => paint.dispose(), [paint]);

  useFrame(() => {
    const c = line();
    const { caught, broken, stone: risen } = wallBeat(c);
    const shown = smoothstep(WALL - 0.39, WALL - 0.32, c);
    // Most of the way goes with the camera; the last part to the wall is the reader's to scroll.
    const way = 0.8 * smoothstep(WALL - 0.42, WALL - 0.02, c) + 0.2 * smoothstep(WALL - 0.1, WALL + 0.21, c);
    // At rest it lies on a side, not on an edge.
    const quarters = still ? Math.round(way * turns) : way * turns;
    const tip = (quarters % 1) * (Math.PI / 2);
    packet.current.visible = shown > 0 && c < WALL + 2;
    packet.current.position.set(stopX - (turns - quarters) * side, 0, THREE.MathUtils.lerp(LANE_GRAVE, LANE_WALL, way));

    // A cube that rolls on its edges, as the other packets of the wall do.
    cube.current.visible = broken === 0;
    cube.current.position.y = (side / Math.SQRT2) * Math.sin(tip + Math.PI / 4) * shown;
    cube.current.rotation.z = -tip;
    cube.current.scale.setScalar(Math.max(shown, 0.01));
    pieces.current.visible = broken > 0;
    if (drawn.current !== broken) {
      drawn.current = broken;
      for (let i = 0; i < PIECES; i++) placePiece(pieces.current, i, broken * 1.2, side);
      pieces.current.instanceMatrix.needsUpdate = true;
    }
    paint.color.copy(palette.paper).lerp(palette.danger, caught);
    paint.emissive.copy(palette.paper).multiplyScalar(0.3).lerp(palette.dangerGlow, caught * (1 - 0.6 * smoothstep(0.5, 1, broken)));

    tag.current.shown = shown * (1 - smoothstep(0.1, 0.5, broken));
    tag.current.tone = -caught;

    stone.current.visible = risen > 0;
    stone.current.position.y = -(STONE_H + 0.1) * (1 - risen);
    // The dead packet's answer, on the wall that stopped it.
    const lit = smoothstep(0, 0.5, broken);
    sign.current.visible = lit > 0;
    if (signText.current) signText.current.fillOpacity = lit;
  });

  return (
    <>
      <group ref={packet}>
        <group ref={cube}>
          <RoundedBox args={[side, side, side]} radius={0.07} smoothness={3} material={paint} />
        </group>
        <instancedMesh ref={pieces} args={[undefined, undefined, PIECES]} material={paint} frustumCulled={false}>
          <boxGeometry />
        </instancedMesh>
        {/* Over the corners of the rolling packet, and in front of the hem of the ghost that it rolls past. */}
        <NameTag tag={tag} position={[0, side * 1.42 + 0.38, side / 2 + 0.28]} />
      </group>
      <group ref={stone} position={[stopX - 0.05, 0, LANE_WALL - 0.2]} rotation-z={0.03} scale={STONE_SCALE}>
        <NameStone />
      </group>
      <group ref={sign} position={[wallX, 4.3, 1.2]}>
        <RoundedBox args={[2.05, 1, 0.1]} radius={0.05} material={ink} />
        <Text
          ref={(t: { fillOpacity: number } | null) => void (signText.current = t)}
          font={FONT}
          fontSize={0.33}
          lineHeight={1.1}
          textAlign="center"
          color={palette.danger}
          position={[0, 0, 0.06]}
          anchorX="center"
          anchorY="middle"
        >
          {"Connection\nreset"}
        </Text>
      </group>
    </>
  );
}

/**
 * The request where its path broke: the dead packet under the torn cable, behind the lens. `found` is how far the lens
 * has found it, 0..1. On a portrait screen the device stands left of it, so there the plate leans on its front.
 */
export function LostRequest({ x, side, tall, found }: { x: number; side: number; tall: boolean; found: { current: number } }) {
  const palette = usePalette();
  const paint = useRef<THREE.MeshStandardMaterial>(null!);
  const tag = useRef<TagState>({ shown: 0, tone: -1 });
  useFrame(() => {
    const k = found.current;
    paint.current.emissive.copy(palette.danger).multiplyScalar(0.15).lerp(palette.dangerGlow, k);
    tag.current.shown = k;
  });
  return (
    <group position={[x, 0, 0.3]}>
      <Shadow x={0} w={side * 0.9} d={side * 0.75} />
      <RoundedBox args={[side, side, side]} radius={0.07} smoothness={3} position={[0, side * 0.55, 0]} rotation={[0, 0.5, 0.12]}>
        <meshStandardMaterial ref={paint} color={palette.danger} roughness={0.8} />
      </RoundedBox>
      <NameTag tag={tag} position={tall ? [-0.4, 0.3, 0.75] : [-side / 2 - 1.47, 0.68, 0]} />
    </group>
  );
}

const RIDER = 0.3;
/** The middle of a ghost over its hem, in its own units. */
const MIDDLE = 1.4;

/** Half the width of the name plate and a gap, and how far over the ghost it stands and in front of the wall. */
const PLATE = 1.35;
const [TAG_UP, TAG_FRONT] = [0.85, 1.35];

/**
 * How far to move the plate at `x`, `y` so that all of it stays in the frame, clear of the chapter rail on the right. On
 * a tall screen the tunnel runs out of the frame on both sides.
 */
function intoFrame(state: RootState, x: number, y: number): number {
  const left = spot.set(x, y, TAG_FRONT).project(state.camera).x;
  const unit = spot.set(x + 1, y, TAG_FRONT).project(state.camera).x - left;
  const px = 2 / state.size.width;
  const goal = Math.min(1 - 40 * px - PLATE * unit, Math.max(-1 + 8 * px + PLATE * unit, left));
  // Not farther than its own half: a ghost out of the frame takes its name with it.
  return THREE.MathUtils.clamp((goal - left) / unit, -PLATE, PLATE);
}

/** The same request, sent again: a ghost with the name over it, through the tunnel to the edge of the open internet. */
export function GhostRequest({ curve, wallX }: { curve: THREE.Curve<THREE.Vector3>; wallX: number }) {
  const line = useRequestLine();
  const still = useReducedMotion();
  const ghost = useGhostState({ position: [0, 0, 0], scale: RIDER, still: true, fade: 0 });
  const tag = useRef<TagState>({ shown: 0, tone: 0 });
  const over = useRef<THREE.Group>(null!);
  useFrame((state) => {
    const c = line();
    const u = tunnelRide(c);
    const g = ghost.current;
    const { x, y } = curve.getPointAt(u, g.position);
    g.position.y -= MIDDLE * RIDER;
    g.fade = smoothstep(0.01, 0.07, u) * (still ? 1 - smoothstep(CONNECT + 1, CONNECT + 1.15, c) : 1 - smoothstep(CONNECT + 0.88, CONNECT + 0.98, c));
    // On the ride the camera takes its place in the tunnel.
    g.fade *= 1 - ride.on;
    g.lag = 0.8 * Math.sin((u / 0.9) * Math.PI);
    g.look = 1;
    // An outline in the wall, as every ghost.
    g.phase = smoothstep(wallX - 1.6, wallX - 1, x) * (1 - smoothstep(wallX + 1, wallX + 1.6, x));
    tag.current.shown = g.fade;
    tag.current.tone = smoothstep(0.75, 0.9, u);
    if (tag.current.shown > 0.01) over.current.position.set(x + intoFrame(state, x, y + TAG_UP), y + TAG_UP, TAG_FRONT);
  });
  return (
    <>
      <Ghost state={ghost} id={9} small />
      <group ref={over}>
        <NameTag tag={tag} />
      </group>
    </>
  );
}
