import { Line, RoundedBox, Text } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { CHAPTERS } from "~/story/chapters";
import { Board } from "./Board";
import { Crow, type CrowState } from "./Crow";
import { burst, crossed } from "./Effects";
import { Gate, GATE_H, useGateParts, type GateState } from "./Gate";
import { Ghost, Shadow, useGhostState } from "./Ghost";
import { hash, local, pointer, since, smoothstep, toPointer, useChapter, useMaterials, usePalette, useSceneTime } from "./kit";
import {
  AppMark,
  BrickTower,
  CABLE_Y,
  Crate,
  CRATE,
  glassMaterial,
  Globe,
  LAMP_Y,
  LampPost,
  Lantern,
  Lens,
  Phone,
  SealedName,
  type LampLight,
} from "./Props";
import { Tree } from "./Scenery";
import { drawDiagnostics, drawStatus, ScreenCanvas } from "./Screen";
import { cord, merged } from "./shapes";
import { placeInFrame, type Framed } from "./shots";
import { FONT, Tomb, TOMB_FRONT, TOMB_H, type TombState } from "./Tomb";

const at = (id: string) => CHAPTERS.findIndex((c) => c.id === id);
const station = (id: string) => CHAPTERS[at(id)]!.station;
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** Whether the screen is upright, so it frames a slice of each station (see `TALL` in shots.ts). */
const useTall = () => useThree((s) => s.size.width <= s.size.height);
/** The shares of the crack at which chips fall from it. */
const CHIP_MARKS = [0.05, 0.4, 0.75];
// Scratch vectors of the frame loops.
const REST = new THREE.Vector3();
const SPOT = new THREE.Vector3();

/**
 * Rest in peace, DPI (SceneWelcome.kt). It opens as the app icon: the ghost inside the tombstone. The ghost leaves
 * the stone through its top, the carving shows, the stone cracks and leans, and a crow lands on it.
 */
export function RipStation() {
  const palette = usePalette();
  const chapter = useChapter();
  const time = useSceneTime();
  const x0 = station("rip");
  const tomb = useRef<TombState>({ carving: 0, cracked: 0, tilt: 0 });
  const ghost = useGhostState({ position: [x0, 1, TOMB_FRONT + 0.05], scale: 1.4, still: true });
  const crow = useRef<CrowState>({ position: new THREE.Vector3(), flying: 0, head: 0, visible: false });

  const cracks = useRef(Infinity);
  const landed = useRef(Infinity);
  const landedAt = useRef(-Infinity);

  useFrame(() => {
    const p = local(chapter.current, at("rip"));
    const rise = smoothstep(0.06, 0.24, p);
    const glide = smoothstep(0.24, 0.42, p);
    const g = ghost.current;
    g.position.set(x0, mix(1, TOMB_H + 1.2, rise), mix(TOMB_FRONT + 0.05, 0.4, rise)).lerp(REST.set(x0 + 4.6, 0.9, 1.6), glide);
    g.scale = mix(1.4, 1, rise);
    g.still = rise < 0.01;
    // An outline as it rises through the stone and over it; solid again once it is clear.
    g.phase = smoothstep(0.02, 0.3, rise) * (1 - smoothstep(0.1, 0.7, glide));
    g.lag = Math.sin(glide * Math.PI) * 0.9;
    g.look = glide > 0.95 ? -0.6 : 0;

    const s = tomb.current;
    // The stone shakes just before the ghost comes out of it.
    s.tremble = Math.sin(time.current * 90) * 0.03 * smoothstep(0.02, 0.04, p) * (1 - smoothstep(0.06, 0.1, p));
    s.carving = smoothstep(0.2, 0.38, p);
    const before = cracks.current;
    s.cracked = smoothstep(0.34, 0.52, p);
    s.tilt = -0.045 * s.cracked;
    // Chips fall as the crack opens.
    for (const mark of CHIP_MARKS) {
      if (before < mark && s.cracked >= mark) {
        burst(SPOT.set(x0 + 0.7, TOMB_H * (0.9 - mark * 0.4), TOMB_FRONT + 0.1), palette.stone, 4, { speed: 1.6, size: 0.08, gravity: 9, span: 1.6 });
      }
    }
    cracks.current = s.cracked;

    // The crow is down on the stone before the camera leaves for the wall.
    const flight = smoothstep(0.42, 0.6, p);
    if (crossed(landed, flight, 1)) {
      landedAt.current = time.current;
      burst(SPOT.set(x0 + 0.4, TOMB_H + 0.1, 0), palette.stone, 5, { speed: 1, size: 0.12, gravity: 1.5, span: 0.6 });
    }
    // It dips on its legs as it lands.
    const settle = since(time.current, landedAt.current);
    const c = crow.current;
    c.visible = flight > 0;
    c.flying = flight < 1 ? 1 : 0;
    c.position.set(
      x0 + 0.4 - (1 - flight) * 11 - Math.sin(flight * Math.PI) * 1.5,
      TOMB_H + 0.45 + (1 - flight) ** 2 * 8 - 0.1 * Math.exp(-5 * settle) * Math.sin(settle * 16),
      0,
    );
    const turn = Math.sin(time.current * 0.8);
    c.head = turn > 0.6 ? 1 : turn < -0.7 ? -1 : 0;
  });

  return (
    <group>
      <Shadow x={x0} w={4.6} d={1.2} />
      <Tomb state={tomb} x={x0} />
      <Ghost state={ghost} id={1} light />
      <Crow state={crow} time={time} />
      <Tree x={x0 - 7.5} z={-2} />
    </group>
  );
}

/**
 * The wall (WallScene.kt). A brick wall with wire and a scanner stands between the apps and the open internet. The
 * plain packets of the apps roll to the wall; the scanner sees them, and they stop. Ghosts pass through.
 */
export function WallStation() {
  const palette = usePalette();
  const { ink } = useMaterials();
  const time = useSceneTime();
  const x0 = station("wall");
  const wallX = x0 + 1;
  const beam = useRef<THREE.Group>(null!);
  const spot = useRef<THREE.SpotLight>(null!);
  const spotTarget = useRef<THREE.Object3D>(null!);
  useEffect(() => void (spot.current.target = spotTarget.current), []);
  const beamGeometry = useMemo(() => {
    // An open cone with its tip at the scanner, 7.6 long, pointing down.
    const g = new THREE.ConeGeometry(1.5, BEAM, 40, 1, true);
    g.translate(0, -BEAM / 2, 0);
    return g;
  }, []);
  // The beam as a volume of light: faint at the lens, strongest near the ground, and soft at its sides, where the
  // eye looks along its surface and not through it.
  const beamLight = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { tint: { value: palette.danger } },
        vertexShader:
          "varying vec3 vN; varying vec3 vV; varying float vAlong; void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; vAlong = 1.0 - uv.y; gl_Position = projectionMatrix * mv; }",
        fragmentShader:
          "uniform vec3 tint; varying vec3 vN; varying vec3 vV; varying float vAlong; void main() { float facing = abs(dot(normalize(vN), normalize(vV))); float a = 0.3 * mix(0.1, 1.0, vAlong * vAlong) * pow(facing, 1.5) * (1.0 - smoothstep(0.9, 1.0, vAlong)); gl_FragColor = vec4(tint, a);\n#include <colorspace_fragment>\n}",
      }),
    [palette],
  );
  useEffect(() => () => beamLight.dispose(), [beamLight]);
  const packets = useRef<(THREE.Group | null)[]>([]);
  const packetMats = useRef<(THREE.MeshStandardMaterial | null)[]>([]);
  const riders = [useGhostState({ position: [0, 0, 0], scale: 0.5 }), useGhostState({ position: [0, 0, 0], scale: 0.5 })];
  const cone = useRef<THREE.Mesh>(null!);
  const wasStopped = useRef([true, true, true]);
  // A packet stops with its face just short of the bricks, after a whole number of quarter turns.
  const stopX = wallX - 1.455;
  const loop = useMemo(() => {
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      pts.push([x0 - 6 + Math.cos(a) * 2.4, 2.6 + Math.sin(a) * 1.6, 0.5]);
    }
    return pts;
  }, [x0]);

  const scanner = useMemo(() => new THREE.Vector3(wallX - 0.7, 7.72, 1.5), [wallX]);
  const aim = useMemo(() => new THREE.Vector2(), []);

  useFrame((frame, delta) => {
    const t = time.current;
    // The scanner locks on the packet that comes up to the wall; with none in reach it sweeps.
    let turn = -0.35 + Math.sin(t * 1.4) * 0.22;
    packets.current.forEach((pk, i) => {
      if (!pk) return;
      const u = (t * 0.28 + i / 3) % 1;
      const run = Math.min(1, u * 1.4);
      const stopped = run >= 1;
      // A cube that rolls: a quarter turn for each of its sides, and its centre rises as it tips over an edge.
      const quarters = run * TURNS;
      const tip = (quarters % 1) * (Math.PI / 2);
      const x = mix(stopX - TURNS * SIDE, stopX, run);
      const z = 0.6 + (i - 1) * 0.5;
      pk.position.set(x, (SIDE / Math.SQRT2) * Math.sin(tip + Math.PI / 4), z);
      pk.rotation.z = -quarters * (Math.PI / 2);
      // It grows out of the apps and shrinks away at the wall: no packet appears or goes by a cut.
      pk.scale.setScalar(smoothstep(0, 0.05, u) * (1 - smoothstep(0.88, 1, u)));
      const m = packetMats.current[i];
      // A stopped packet turns to the danger colour and glows with it.
      const caught = smoothstep(0.93, 1, run);
      if (m) m.color.copy(palette.paper).lerp(palette.danger, caught);
      if (m) m.emissive.copy(palette.paper).multiplyScalar(0.2).lerp(palette.dangerGlow, caught);
      if (stopped && !wasStopped.current[i]) burst(SPOT.set(x + 0.3, 0.4, z), palette.dangerGlow, 3, { speed: 2.2, size: 0.1, span: 0.6 });
      wasStopped.current[i] = stopped;
      // The window is shorter than the gap between packets, so the sweep plays between two of them.
      if (u > 0.54 && u < 0.84) turn = Math.atan2(x - scanner.x, scanner.y - 0.3);
    });
    // The reader's pointer takes the scanner over while it moves.
    if (pointer.idle < 3) {
      toPointer(frame, scanner, aim);
      turn = THREE.MathUtils.clamp(Math.atan2(aim.x, -aim.y), -1.2, 0.3);
    }
    beam.current.rotation.z = THREE.MathUtils.damp(beam.current.rotation.z, turn, 6, delta);
    // The beam is as long as it takes to reach the ground at its angle.
    cone.current.scale.y = scanner.y / Math.cos(beam.current.rotation.z) / BEAM;
    riders.forEach((r, i) => {
      const u = (t * 0.12 + i * 0.5) % 1;
      const x = mix(x0 - 5, x0 + 7, u);
      r.current.position.set(x, 1.6 + Math.sin(u * Math.PI) * 1.2, 0.2 - i * 0.6);
      const inside = smoothstep(wallX - 1.7, wallX - 1, x) * (1 - smoothstep(wallX + 1, wallX + 1.7, x));
      r.current.phase = inside;
      r.current.lag = 0.8;
      // It comes out of the apps by a fade, and goes into the globe.
      r.current.fade = smoothstep(0, 0.08, u) * (1 - smoothstep(0.93, 1, u));
    });
  });

  return (
    <group>
      <Line points={loop} color={palette.signal} lineWidth={2} dashed dashSize={0.25} gapSize={0.18} />
      {[
        [-1.2, 3.1],
        [0, 3.4],
        [1.1, 2.9],
        [-0.6, 2],
        [0.7, 1.9],
      ].map(([dx, y], i) => (
        <AppMark key={i} glyph={i} position={[x0 - 6 + dx!, y!, 0.5]} />
      ))}
      <BrickTower x={wallX} />
      {/* The scanner on top of the wall, and its red beam sweeping the ground in front of it. */}
      <group position={scanner}>
        {/* An arm out of the coping holds the head in front of the wall. */}
        <mesh position={[0, 0, -0.3]} material={ink}>
          <boxGeometry args={[0.12, 0.12, 0.6]} />
        </mesh>
        <group ref={beam} rotation-z={-0.35}>
          {/* The head turns with the beam: a pill with a hood, and the red lens in its end. */}
          <mesh position={[0, 0.2, 0]}>
            <capsuleGeometry args={[0.24, 0.4, 6, 20]} />
            <meshStandardMaterial color={palette.stone} roughness={0.55} metalness={0.35} />
          </mesh>
          <mesh position={[0, -0.16, 0]}>
            <cylinderGeometry args={[0.27, 0.3, 0.22, 20, 1, true]} />
            <meshStandardMaterial color={palette.ink} roughness={0.5} metalness={0.4} side={THREE.DoubleSide} />
          </mesh>
          <mesh position={[0, -0.14, 0]}>
            <sphereGeometry args={[0.17, 16, 12]} />
            <meshBasicMaterial color={palette.dangerGlow} />
          </mesh>
          <mesh ref={cone} geometry={beamGeometry} material={beamLight} userData={{ noShadow: true }} />
          {/* In the lens: three.js puts a spot light one unit up when it has no place of its own. */}
          <spotLight ref={spot} position={[0, -0.14, 0]} color={palette.danger} intensity={260} distance={24} angle={0.2} penumbra={0.35} decay={1.8} />
          <object3D ref={spotTarget} position={[0, -7.6, 0]} />
        </group>
      </group>
      {[0, 1, 2].map((i) => (
        <group key={i} ref={(g) => void (packets.current[i] = g)}>
          <RoundedBox args={[SIDE, SIDE, SIDE]} radius={0.07} smoothness={3}>
            <meshStandardMaterial ref={(m) => void (packetMats.current[i] = m)} color={palette.paper} roughness={0.8} />
          </RoundedBox>
        </group>
      ))}
      {riders.map((r, i) => (
        <Ghost key={i} state={r} id={10 + i} small />
      ))}
      <Globe x={x0 + 7.5} />
    </group>
  );
}

/** The length of the scanner's beam cone before it is stretched to the ground. */
const BEAM = 7.6;
/** The side of a plain packet, and the quarter turns it rolls before the wall. */
const SIDE = 0.55;
const TURNS = 8;

const NAME = "EXAMPLE.ORG";
const NOISE = "#%&*@!?$#%&";
/** How far to the left of the ghost of the Trouble scene its lens is, in world units (see `Lens`). */
const LENS_DX = 1.12;
/** The height of the gantry's beam, and of the arm on it. */
const ARM_Y = 5.5;

/**
 * The checkpoint (CheckpointScene.kt). A board over a gantry; the ghost carries a sealed name through it. The stamp
 * of the censor comes down, goes through the ghost, and marks only the ground. Under the gantry the name reads as
 * noise.
 */
export function CheckpointStation() {
  const palette = usePalette();
  const { ink } = useMaterials();
  const chapter = useChapter();
  const x0 = station("checkpoint");
  const ghost = useGhostState({ position: [x0 - 6, 1, 0.6] });
  const stamp = useRef<THREE.Group>(null!);
  const shaft = useRef<THREE.Mesh>(null!);
  const mark = useRef<THREE.MeshBasicMaterial>(null!);
  const stampLight = useRef<THREE.PointLight>(null!);
  const board = useRef(NAME);
  const struck = useRef(Infinity);
  // What the stamp prints (CheckpointScene.kt): a frame, a ring and a stroke across it. Drawn in greys: the
  // material reads it as its alpha.
  const print = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 384;
    canvas.height = 256;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, 384, 256);
    g.strokeStyle = "#fff";
    g.lineWidth = 16;
    g.lineCap = "round";
    g.beginPath();
    g.roundRect(14, 14, 356, 228, 26);
    g.stroke();
    g.beginPath();
    g.arc(192, 128, 62, 0, Math.PI * 2);
    g.stroke();
    g.beginPath();
    g.moveTo(96, 200);
    g.lineTo(288, 56);
    g.stroke();
    return new THREE.CanvasTexture(canvas);
  }, []);
  useEffect(() => () => print.dispose(), [print]);

  useFrame(() => {
    const p = local(chapter.current, at("checkpoint"));
    const walk = smoothstep(0.05, 0.85, p);
    const g = ghost.current;
    g.position.set(mix(x0 - 6, x0 + 6, walk), 1, 0.6);
    g.lag = Math.sin(walk * Math.PI) * 0.7;
    const down = smoothstep(0.38, 0.46, p) * (1 - smoothstep(0.56, 0.64, p));
    stamp.current.position.y = mix(4.4, 0.03, down);
    // The shaft runs from the block up to the arm of the gantry, whatever the height of the block.
    const shaftLength = ARM_Y - 0.15 - (stamp.current.position.y + 0.5);
    shaft.current.scale.y = shaftLength;
    shaft.current.position.y = 0.5 + shaftLength / 2;
    // Dust goes up on both sides where the stamp comes down.
    if (crossed(struck, down, 0.97)) {
      for (const dx of [-1.1, 1.1]) burst(SPOT.set(x0 + dx, 0.1, 0.9), palette.stone, 4, { speed: 1.2, size: 0.12, gravity: 1.5, span: 0.6 });
    }
    // The ghost is an outline from before the block reaches it until it is clear of the block (2.2 apart).
    g.phase = smoothstep(0, 0.12, down) * (1 - smoothstep(2.2, 2.8, Math.abs(g.position.x - x0)));
    mark.current.opacity = smoothstep(0.45, 0.5, p) * 0.85;
    stampLight.current.intensity = 4 + down * 30;
    // Under the gantry the name is noise: the board shows what the censor reads.
    const under = Math.abs(g.position.x - x0) < 2.6;
    board.current = under ? NOISE : NAME;
  });

  return (
    <group>
      {[-1.8, 1.8].map((dx) => (
        <group key={dx} position={[x0 + dx, 0, -0.4]}>
          <Shadow x={0} w={0.6} d={0.45} />
          {/* The post goes on past the beam and carries the board. */}
          <mesh position={[0, 3, 0]} material={ink}>
            <boxGeometry args={[0.22, 6, 0.22]} />
          </mesh>
          <mesh position={[0, 0.02, 0]} material={ink}>
            <boxGeometry args={[0.7, 0.24, 0.5]} />
          </mesh>
        </group>
      ))}
      <mesh position={[x0, 5.5, -0.4]} material={ink}>
        <boxGeometry args={[4.4, 0.3, 0.3]} />
      </mesh>
      {/* The arm that holds the stamp out over the ghost's path. */}
      <mesh position={[x0, ARM_Y, 0.1]} material={ink}>
        <boxGeometry args={[0.3, 0.3, 1.3]} />
      </mesh>
      <Board position={[x0, 6.58, -0.4]} text={board} />
      <group ref={stamp} position={[x0, 4.4, 0.6]}>
        {/* The plate that prints, the tray that holds it, and the block that presses it. */}
        <mesh position={[0, 0.05, 0]}>
          <boxGeometry args={[1.8, 0.1, 1.2]} />
          <meshBasicMaterial color={palette.dangerGlow} />
        </mesh>
        <RoundedBox args={[1.94, 0.16, 1.34]} radius={0.05} position={[0, 0.17, 0]} material={ink} />
        <RoundedBox args={[1.3, 0.34, 0.85]} radius={0.08} position={[0, 0.38, 0]} material={ink} />
        <pointLight ref={stampLight} position={[0, 0.5, 0.9]} color={palette.danger} distance={7} decay={1.6} />
        <mesh ref={shaft} material={ink}>
          <cylinderGeometry args={[0.1, 0.1, 1, 14]} />
        </mesh>
      </group>
      <mesh position={[x0, 0.02, 0.6]} rotation-x={-Math.PI / 2}>
        <planeGeometry args={[1.8, 1.2]} />
        <meshBasicMaterial ref={mark} color={palette.danger} alphaMap={print} transparent opacity={0} depthWrite={false} />
      </mesh>
      <Ghost state={ghost} id={3}>
        <SealedName />
      </Ghost>
    </group>
  );
}

/** How far left of the station the ghost starts its walk: right of the device, so it does not hide the screen. */
const WALK = 4.3;

/**
 * Trouble (TroubleScene.kt). The line from the device to the open internet hangs broken between two posts. The
 * ghost takes a lens along the line; the lamp of each post that still carries the signal turns to the signal
 * colour, and the lamp at the break turns to the danger colour.
 */
export function TroubleStation() {
  const palette = usePalette();
  const { ink } = useMaterials();
  const chapter = useChapter();
  const time = useSceneTime();
  const x0 = station("trouble");
  const tall = useTall();
  const posts = [-4.5, -2, 0.5, 3, 5.5].map((dx) => x0 + dx);
  const BREAK = 3; // the lamp at the break
  const lamps = useRef<(LampLight | null)[]>([]);
  const signalLight = useRef<THREE.PointLight>(null!);
  const dangerLight = useRef<THREE.PointLight>(null!);
  const ghost = useGhostState({ position: [x0 - WALK, 3.4, 0.8], scale: 0.7 });
  const lampAt = useMemo(() => new THREE.Vector3(), []);
  const near = useMemo(() => new THREE.Vector2(), []);
  const sparked = useRef<number | null>(null);
  const cables = useMemo(() => {
    const sag = (a: number, b: number, broken: 0 | 1 | 2) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 16; i++) {
        const u = i / 16;
        if (broken === 1 && u > 0.45) break;
        if (broken === 2 && u < 0.55) continue;
        const hang = broken ? (broken === 1 ? (u / 0.45) ** 2 * -1.2 : ((1 - u) / 0.45) ** 2 * -1.2) : 0;
        pts.push(new THREE.Vector3(mix(a, b, u), CABLE_Y - Math.sin(u * Math.PI) * 0.45 + hang, 0));
      }
      return pts;
    };
    // A torn end: the strands of the cable spread apart.
    const frayed = (end: THREE.Vector3, before: THREE.Vector3) =>
      [0, 1, 2, 3].map((k) => {
        const out = end.clone().sub(before).normalize();
        const away = new THREE.Vector3(Math.cos(k * 1.9) * 0.1, Math.sin(k * 2.3) * 0.06, Math.sin(k * 1.9) * 0.12);
        const tip = end.clone().addScaledVector(out, 0.2 + hash(k + 3) * 0.12).add(away);
        return cord([end, end.clone().lerp(tip, 0.5).addScaledVector(away, -0.25), tip], 0.011, 6, 4);
      });
    const span = (pts: THREE.Vector3[]) => cord(pts, 0.036, 32, 8);
    const live: THREE.BufferGeometry[] = [span(sag(x0 - 6.8, posts[0]!, 0))];
    // The spans past the break carry nothing: they are dull, not the colour of the signal.
    const dead: THREE.BufferGeometry[] = [span(sag(posts[posts.length - 1]!, x0 + 6.8, 0))];
    for (let i = 0; i < posts.length - 1; i++) {
      if (i !== BREAK - 1) {
        (i < BREAK ? live : dead).push(span(sag(posts[i]!, posts[i + 1]!, 0)));
        continue;
      }
      const near = sag(posts[i]!, posts[i + 1]!, 1);
      const far = sag(posts[i]!, posts[i + 1]!, 2);
      live.push(span(near), ...frayed(near[near.length - 1]!, near[near.length - 2]!));
      dead.push(span(far), ...frayed(far[0]!, far[1]!));
    }
    return { live: merged(live), dead: merged(dead) };
  }, [x0]); // eslint-disable-line react-hooks/exhaustive-deps -- posts derive from x0
  useEffect(() => () => (cables.live.dispose(), cables.dead.dispose()), [cables]);

  // The ghost holds the lens below it, to its left: the walk puts the lens on each lamp in turn and ends on the break.
  const walked = () => mix(x0 - WALK, posts[BREAK]! + LENS_DX, smoothstep(0.08, 0.52, local(chapter.current, at("trouble"))));
  const testedFrom = (lensX: number) => (i: number) => (i <= BREAK ? smoothstep(posts[i]! - 0.9, posts[i]! - 0.1, lensX) : 0);

  useFrame((frame) => {
    const gx = walked();
    const tested = testedFrom(gx - LENS_DX);
    lamps.current.forEach((lamp, i) => {
      if (!lamp) return;
      let on = tested(i);
      // The reader can test the line before the ghost does: a lamp under the pointer shows what it carries.
      // Past the break nothing arrives, so those lamps stay dark.
      if (pointer.idle < 4 && i <= BREAK) {
        on = Math.max(on, 1 - smoothstep(0.08, 0.2, toPointer(frame, lampAt.set(posts[i]!, LAMP_Y, 0), near).length()));
      }
      lamp.light(i === BREAK ? palette.dangerGlow : palette.signalGlow, on);
    });
    // One signal light rides the last lit lamp; the break has its own red light.
    let last = 0;
    for (let i = 1; i < BREAK; i++) if (tested(i) > 0.5) last = i;
    // Under the lamp, clear of the ghost that floats over it: any nearer and its hem burns out.
    signalLight.current.position.set(posts[last]!, 2, 0.9);
    signalLight.current.intensity = 11 * tested(0);
    dangerLight.current.intensity = 34 * tested(BREAK);
    const g = ghost.current;
    // It leans the way it goes: forward as the reader scrolls on, back as the reader scrolls back, not at all at rest.
    const step = gx - g.position.x;
    g.lag = Math.abs(step) > 1e-4 ? Math.sign(step) * 0.5 : 0;
    g.position.set(gx, LAMP_Y + 0.85, 0.8);
    // The loose end spits a few sparks now and then, while the camera is here.
    const beat = Math.floor(time.current / 4.8);
    if (sparked.current !== null && beat !== sparked.current && Math.abs(chapter.current - at("trouble") - 0.4) < 0.7) {
      burst(SPOT.set(posts[BREAK - 1]! + 1.1, 1.05, 0), palette.dangerGlow, 3, { speed: 1.8, size: 0.08, span: 0.6 });
    }
    sparked.current = beat;
  });

  return (
    <group>
      {/* The device shows what the walk finds: a probe for each post up to the break. A portrait screen sees only the
          middle of the line, so there the device stands in front of it. */}
      <group position={tall ? [x0 - 2, 0, 4.5] : [x0 - 6.9, 0, 0.6]} rotation-y={tall ? 0.06 : 0.16}>
        <Phone x={0} h={3.7}>
          <ScreenCanvas h={3.7} draw={drawDiagnostics} read={() => [posts.filter((_, i) => testedFrom(walked() - LENS_DX)(i) > 0.5).length]} />
        </Phone>
      </group>
      <mesh geometry={cables.live}>
        <meshStandardMaterial color={palette.signal} emissive={palette.signal} emissiveIntensity={0.75} roughness={0.5} />
      </mesh>
      <mesh geometry={cables.dead} material={ink} />
      {posts.map((px, i) => (
        <LampPost key={i} x={px} lamp={(l) => void (lamps.current[i] = l)} />
      ))}
      <pointLight ref={signalLight} color={palette.signal} distance={8} decay={1.6} intensity={0} />
      <pointLight ref={dangerLight} position={[posts[BREAK]!, 2.9, 0.4]} color={palette.danger} distance={8} decay={1.6} intensity={0} />
      <Ghost state={ghost} id={4}>
        <Lens />
      </Ghost>
      <Globe x={x0 + 7.6} />
    </group>
  );
}

/**
 * Connect (ConnectScene.kt). The ghost presses the one button of the device. The button lights, a key shows, and
 * a tunnel grows from the device through the wall to the open internet; small ghosts ride it and turn to outlines
 * in the wall.
 */
export function ConnectStation() {
  const palette = usePalette();
  const { ink } = useMaterials();
  const chapter = useChapter();
  const time = useSceneTime();
  const x0 = station("connect");
  const wallX = x0 + 1.6;
  const lights = useRef<(THREE.PointLight | null)[]>([]);
  const tube = useRef<THREE.Mesh>(null!);
  const curve = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        // It leaves the port on the device straight up, then bends toward the wall.
        new THREE.Vector3(x0 - 5, 3.45, 0),
        new THREE.Vector3(x0 - 4.8, 4.35, 0),
        new THREE.Vector3(x0 - 2, 5.2, 0),
        new THREE.Vector3(wallX, 4.6, 0),
        new THREE.Vector3(x0 + 5, 4.2, 0),
        new THREE.Vector3(x0 + 7.4, 2.6, 0),
      ]),
    [x0, wallX],
  );
  const geometry = useMemo(() => new THREE.TubeGeometry(curve, 160, TUBE_R, 28, false), [curve]);
  const glass = useMemo(() => glassMaterial(palette.signalGlow, 0.1, 0.7), [palette]);
  useEffect(() => () => glass.dispose(), [glass]);
  const riders = [0, 1, 2, 3].map(() => useGhostState({ position: [0, 0, 0], scale: RIDER, still: true })); // eslint-disable-line react-hooks/rules-of-hooks -- fixed count
  const presser = useGhostState({ position: [x0 - PRESSER_X, 0.9, 1.2] });
  const spark = useRef<THREE.Mesh>(null!);
  const tip = useRef<THREE.Mesh>(null!);
  const holes = useRef<(THREE.Mesh | null)[]>([]);
  // Where the tunnel goes into the wall and comes out of it: a ring opens on each face as the tunnel gets there.
  const holeAt = useMemo(
    () =>
      [wallX - 1.1, wallX + 1.1].map((face) => {
        let u = 0;
        while (u < 1 && curve.getPointAt(u).x < face) u += 0.005;
        return { u, at: curve.getPointAt(u) };
      }),
    [curve, wallX],
  );
  const tapped = useRef(-Infinity);
  const connectedAt = useRef<number | null>(null);
  // The screen of the device. The tap connects it, and the clock runs from the tap: with the tunnel that grows, and with
  // the time that the reader stays. So it is right for a page that opens here, and it starts again after a way back.
  const readStatus = (): [boolean, number, boolean] => {
    const c = chapter.current - at("connect");
    const connected = c > 0.12;
    // The scene's time goes back when reduced motion comes on, so a tap in its future counts from now.
    if (!connected) connectedAt.current = null;
    else connectedAt.current = Math.min(connectedAt.current ?? Infinity, time.current);
    const stayed = time.current - (connectedAt.current ?? time.current);
    // Nobody reads the clock from another chapter, so there it stands and the screen is not drawn again.
    const seconds = connected && c < 1.2 ? Math.floor(15 * smoothstep(0.16, 0.5, c) + stayed) : 0;
    return [connected, seconds, (c > 0.095 && !connected) || since(time.current, tapped.current) < 0.25];
  };
  // Under reduced motion the scene's time stands still, so a tap would leave its spark hanging.
  const animate = useThree((s) => s.frameloop === "always");

  useFrame(() => {
    const p = local(chapter.current, at("connect"));
    const pressed = smoothstep(0.08, 0.16, p);
    const grown = smoothstep(0.16, 0.5, p);
    // A tap on the device presses its button and sends one bright packet as far as the tunnel has grown.
    const sent = since(time.current, tapped.current) / 1.8;
    spark.current.visible = sent < Math.min(1, grown);
    if (spark.current.visible) curve.getPointAt(sent, spark.current.position);
    geometry.setDrawRange(0, Math.floor((geometry.index?.count ?? 0) * grown));
    tube.current.visible = grown > 0.01;
    lights.current.forEach((l, i) => l && (l.intensity = (i === 0 ? pressed : smoothstep(i * 0.3, i * 0.3 + 0.3, grown)) * 22));
    // The ghost leans in to the device, touches the button with narrowed eyes, and comes back.
    const press = Math.sin(pressed * Math.PI);
    const g = presser.current;
    g.position.x = x0 - PRESSER_X + press * 0.65;
    g.lag = press * 0.6;
    g.open = 1 - press * 0.55;
    g.look = 1;
    // A bright point leads the tunnel while it grows.
    tip.current.scale.setScalar(smoothstep(0, 0.03, grown) * (1 - smoothstep(0.95, 1, grown)));
    curve.getPointAt(grown, tip.current.position);
    holes.current.forEach((h, i) => h && h.scale.setScalar(smoothstep(holeAt[i]!.u, holeAt[i]!.u + 0.04, grown)));
    riders.forEach((r, i) => {
      const u = (time.current * 0.1 + i / 4) % 1;
      const s = r.current;
      // A rider comes out of the device and goes into the globe by a fade, and rides only the tunnel that is there.
      s.fade = smoothstep(0, 0.1, u) * (1 - smoothstep(0.9, 1, u)) * smoothstep(u, u + 0.06, grown);
      const pt = curve.getPointAt(u, SPOT);
      s.position.set(pt.x, pt.y - RIDER_MIDDLE * RIDER, pt.z);
      s.lag = 0.8;
      s.phase = smoothstep(wallX - 1.6, wallX - 1, pt.x) * (1 - smoothstep(wallX + 1, wallX + 1.6, pt.x));
    });
  });

  return (
    <group>
      <group
        onClick={animate ? () => void (tapped.current = time.current) : undefined}
        onPointerOver={animate ? () => void (document.body.style.cursor = "pointer") : undefined}
        onPointerOut={animate ? () => void (document.body.style.cursor = "") : undefined}
      >
        <Phone x={x0 - 5} h={3.4}>
          <ScreenCanvas h={3.4} draw={drawStatus} read={readStatus} />
        </Phone>
      </group>
      <mesh ref={spark} visible={false} userData={{ noShadow: true }}>
        <sphereGeometry args={[0.3, 16, 12]} />
        <meshBasicMaterial color={palette.signalGlow} />
      </mesh>
      <mesh ref={tip} scale={0} userData={{ noShadow: true }}>
        <sphereGeometry args={[0.2, 12, 8]} />
        <meshBasicMaterial color={palette.signalGlow} />
      </mesh>
      {holeAt.map(({ at: hole }, i) => (
        <mesh key={i} ref={(h) => void (holes.current[i] = h)} position={hole} rotation-y={Math.PI / 2} userData={{ noShadow: true }}>
          <torusGeometry args={[TUBE_R + 0.1, 0.06, 10, 40]} />
          <meshBasicMaterial color={palette.signalGlow} />
        </mesh>
      ))}
      <mesh ref={tube} geometry={geometry} material={glass} />
      {/* The port on top of the device that the tunnel comes out of. */}
      <group position={[x0 - 5, 3.45, 0]}>
        <mesh position={[0, 0.03, 0]} material={ink}>
          <cylinderGeometry args={[TUBE_R + 0.08, TUBE_R + 0.14, 0.14, 32]} />
        </mesh>
        <mesh position={[0, 0.12, 0]} rotation-x={Math.PI / 2} material={ink}>
          <torusGeometry args={[TUBE_R + 0.04, 0.06, 10, 40]} />
        </mesh>
      </group>
      <BrickTower x={wallX} h={6.25} />
      {[0, 0.35, 0.7].map((u, i) => {
        const pt = curve.getPointAt(u);
        return (
          <pointLight
            key={u}
            ref={(l) => void (lights.current[i] = l)}
            position={i === 0 ? [x0 - 5, 2, 0.95] : [pt.x, pt.y - 0.6, 0.8]}
            color={palette.signal}
            distance={9}
            decay={1.6}
            intensity={0}
          />
        );
      })}
      {riders.map((r, i) => (
        <Ghost key={i} state={r} id={20 + i} small />
      ))}
      <Ghost state={presser} id={5} />
      <Globe x={x0 + 7.4} />
    </group>
  );
}

/** The radius of the tunnel, the size of the ghosts that ride in it, and the middle of a ghost over its hem. */
const TUBE_R = 0.5;
const RIDER = 0.24;
const RIDER_MIDDLE = 1.4;
/** How far left of the station the ghost that taps waits: at full reach it stands beside the button, not over it. */
const PRESSER_X = 7.45;

/** Where the three barriers stand, from the station. */
const GATES = [-4, -0.4, 3.2];

/**
 * The barriers (BarrierScene.kt). Three barriers stand on the road to the open internet, each with the eye of a
 * scanner. The ghost does not open a barrier: it goes through it, the eye turns to the signal, and the barrier cracks.
 */
export function BarrierStation() {
  const palette = usePalette();
  const chapter = useChapter();
  const x0 = station("barrier");
  const ghost = useGhostState({ position: [x0 - 6.9, 1.1, 0.1] });
  const parts = useGateParts();
  const gates = useMemo(() => GATES.map(() => ({ current: { scanned: 0, passed: 0 } as GateState })), []);
  const struck = useRef(GATES.map(() => ({ current: Infinity })));

  useFrame(() => {
    const p = local(chapter.current, at("barrier"));
    const walk = smoothstep(0.04, 0.6, p);
    const g = ghost.current;
    const x = mix(x0 - 6.9, x0 + 5.9, walk);
    g.position.x = x;
    g.lag = Math.sin(walk * Math.PI) * 0.7;
    g.look = 1;
    let inside = 0;
    GATES.forEach((dx, i) => {
      const door = x0 + dx;
      inside = Math.max(inside, smoothstep(door - 2.1, door - 1.4, x) * (1 - smoothstep(door + 1.4, door + 2.1, x)));
      const state = gates[i]!.current;
      state.scanned = smoothstep(door - 2.8, door - 2.3, x);
      state.passed = smoothstep(door - 0.3, door + 1.4, x);
      // Chips fall as the crack opens.
      if (crossed(struck.current[i]!, state.passed, 0.3)) {
        burst(SPOT.set(door + 0.1, GATE_H * 0.56, 0.6), palette.stone, 6, { speed: 1.6, size: 0.08, gravity: 9, span: 1.6 });
      }
    });
    g.phase = inside;
  });

  return (
    <group>
      {GATES.map((dx, i) => (
        <Gate key={dx} x={x0 + dx} number={i + 1} state={gates[i]!} parts={parts} />
      ))}
      <Ghost state={ghost} id={7} />
      <Globe x={x0 + 7.6} />
    </group>
  );
}

/** The seconds of one delivery from the crate, and the rows of the device's screen, from its middle. */
const DELIVERY = 8;
const ROWS = [0.95, 0, -0.95];

/**
 * The relay (ReadyScene.kt). A crate beside the device opens. A server, a route and a pair of controls leave the
 * crate one after the other and take their rows on the screen, and each row gets its mark. The ghost watches and
 * has nothing to do. Then the rows clear, the crate closes, and the next delivery starts.
 */
export function RelayStation() {
  const palette = usePalette();
  const { paper } = useMaterials();
  const time = useSceneTime();
  const x0 = station("relay");
  const crateX = x0 - 3.6;
  const phoneX = x0 + 1.4;
  const phoneH = 4.2;
  const lid = useRef<THREE.Group>(null!);
  const items = useRef<(THREE.Group | null)[]>([]);
  const marks = useRef<(THREE.Mesh | null)[]>([]);
  const ghost = useGhostState({ position: [x0 + 4.2, 1, 1.2], look: -1 });

  useFrame(() => {
    const u = (time.current / DELIVERY) % 1;
    const clear = 1 - smoothstep(0.84, 0.92, u);
    // The lid turns on the corner of the crate that is away from the device.
    lid.current.rotation.z = 1.9 * smoothstep(0, 0.08, u) * (1 - smoothstep(0.92, 1, u));
    items.current.forEach((item, i) => {
      if (!item) return;
      const f = smoothstep(0.1 + i * 0.2, 0.32 + i * 0.2, u);
      const row = phoneH / 2 + 0.05 + ROWS[i]!;
      item.position.set(mix(crateX, phoneX - 0.3, f), mix(CRATE.h * 0.7, row, f) + Math.sin(f * Math.PI) * 2, mix(0, 0.36, f));
      // It grows out of the crate, and goes with its row when the rows clear.
      item.scale.setScalar(smoothstep(0, 0.2, f) * clear);
      marks.current[i]?.scale.setScalar(smoothstep(0.9, 1, f) * clear);
    });
  });

  return (
    <group>
      <Crate x={crateX} lid={lid} />
      <Phone x={phoneX} h={phoneH}>
        {ROWS.map((y) => (
          <mesh key={y} position={[0, y - 0.42, 0]}>
            <planeGeometry args={[1.7, 0.03]} />
            <meshBasicMaterial color={palette.mid} />
          </mesh>
        ))}
      </Phone>
      {/* A server. */}
      <group ref={(g) => void (items.current[0] = g)} scale={0}>
        <RoundedBox args={[0.7, 0.42, 0.12]} radius={0.04} material={paper} />
        {[0.09, -0.09].map((y) => (
          <mesh key={y} position={[0, y, 0.065]}>
            <planeGeometry args={[0.46, 0.05]} />
            <meshBasicMaterial color={palette.ink} />
          </mesh>
        ))}
      </group>
      {/* A route with two ends. */}
      <group ref={(g) => void (items.current[1] = g)} scale={0}>
        <mesh material={paper}>
          <boxGeometry args={[0.5, 0.06, 0.06]} />
        </mesh>
        {[-0.28, 0.28].map((x) => (
          <mesh key={x} position={[x, 0, 0]} material={paper}>
            <sphereGeometry args={[0.12, 16, 12]} />
          </mesh>
        ))}
      </group>
      {/* Two controls. */}
      <group ref={(g) => void (items.current[2] = g)} scale={0}>
        {[
          [0.13, -0.16],
          [-0.13, 0.18],
        ].map(([y, knob]) => (
          <group key={y} position={[0, y!, 0]}>
            <mesh material={paper}>
              <boxGeometry args={[0.7, 0.05, 0.05]} />
            </mesh>
            <mesh position={[knob!, 0, 0]} material={paper}>
              <sphereGeometry args={[0.1, 16, 12]} />
            </mesh>
          </group>
        ))}
      </group>
      {ROWS.map((y, i) => (
        <mesh
          key={y}
          ref={(m) => void (marks.current[i] = m)}
          position={[phoneX + 0.7, phoneH / 2 + 0.05 + y, 0.3]}
          scale={0}
          userData={{ noShadow: true }}
        >
          <sphereGeometry args={[0.11, 16, 12]} />
          <meshBasicMaterial color={palette.signalGlow} />
        </mesh>
      ))}
      <Ghost state={ghost} id={8} />
    </group>
  );
}

/** The seconds that the phone has been connected when the night begins: since the evening. */
const NIGHT_CLOCK = 7 * 3600 + 48 * 60 + 12;
/** The height of the phone, and where it stands in the frame for the reader in each of the last two chapters. */
const NIGHT_PHONE = 2.6;
const HERO: Record<"wide" | "tall", readonly [Framed, Framed]> = {
  // Between the caption and the note; then between the download button and the ghost.
  wide: [
    { right: -0.6, up: -0.25, share: 0.47 },
    { right: -0.09, up: -0.3, share: 0.42 },
  ],
  // Over the note; then over the download button.
  tall: [
    { right: -0.42, up: -0.3, share: 0.34 },
    { right: -0.3, up: 0, share: 0.35 },
  ],
};
/** Where it sleeps, from the station, and how far it is turned away. */
const ASLEEP = new THREE.Vector3(-6.5, 0, 0);
const ASLEEP_TURN = 0.9;
const NEXT = new THREE.Vector3();

/**
 * The night watch (NightScene.kt), at the grave of DPI. The phone sleeps and stays connected; then it wakes, comes
 * forward and turns to the reader, near enough to read. The ghost keeps its round with a lantern.
 */
export function NightStation() {
  const palette = usePalette();
  const time = useSceneTime();
  const x0 = station("night");
  const tomb = useRef<TombState>({ carving: 1, cracked: 1, tilt: -0.045 });
  const ghost = useGhostState({ position: [x0, 1, 1.4] });
  const zs = useRef<((THREE.Object3D & { fillOpacity: number }) | null)[]>([]);
  const flies = useRef<(THREE.Mesh | null)[]>([]);
  const chapter = useChapter();
  const phone = useRef<THREE.Group>(null!);
  const size = useThree((s) => s.size);
  const tall = useTall();
  const awake = () => smoothstep(0.02, 0.3, chapter.current - at("night"));

  useFrame(() => {
    const t = time.current;
    const g = ghost.current;
    const u = (Math.sin(t * 0.3) + 1) / 2;
    // On a portrait screen the phone stands left of the round, so the ghost shows beside it.
    g.position.set(mix(x0 + (tall ? 0.4 : -1.5), x0 + 2.5, u), 1.1, 1.6);
    g.lag = Math.cos(t * 0.3) * 0.5;
    zs.current.forEach((z, i) => {
      if (!z) return;
      const k = (t * 0.35 + i / 3) % 1;
      z.position.set(x0 - 6.5 + k * 0.8, 3.2 + k * 2.2, 0.3);
      z.scale.setScalar(0.5 + k * 0.5);
      // Each letter comes out of the phone and thins away as it rises.
      z.fillOpacity = smoothstep(0, 0.15, k) * (1 - k) * 0.9 * (1 - awake());
    });
    // The way of the phone: from its sleep at the side to the reader, and on to its place beside the download.
    const c = chapter.current - at("night");
    const wake = awake();
    const on = smoothstep(0.6, 1, c);
    const aspect = size.width / size.height;
    const [near, last] = HERO[tall ? "tall" : "wide"];
    const toNear = placeInFrame(at("night"), aspect, Math.min(c, 1), NIGHT_PHONE, near, SPOT);
    const toLast = placeInFrame(at("get"), aspect, c - 1, NIGHT_PHONE, last, NEXT);
    SPOT.lerp(NEXT, on);
    // The phone is placed by its foot, and hangs in the air as the ghosts do.
    SPOT.y += Math.sin(t * 0.9) * 0.03 - NIGHT_PHONE / 2 - 0.05;
    phone.current.position.copy(ASLEEP).setX(x0 + ASLEEP.x).lerp(SPOT, wake);
    phone.current.rotation.y = mix(ASLEEP_TURN, mix(toNear, toLast, on), wake);
    // Fireflies drift over the grave and glow in turn.
    flies.current.forEach((f, i) => {
      if (!f) return;
      f.position.set(
        x0 - 4 + hash(i + 40) * 12 + Math.sin(t * 0.3 + i * 1.7) * 1.2,
        0.9 + hash(i + 50) * 2.6 + Math.sin(t * 0.5 + i * 2.3) * 0.4,
        -1 + hash(i + 60) * 3.5,
      );
      f.scale.setScalar(0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * 1.3 + i * 2.9)));
    });
  });

  return (
    <group>
      <Tomb state={tomb} x={x0 + 5} z={-1.5} />
      <group ref={phone}>
        <Phone x={0} h={NIGHT_PHONE}>
          <ScreenCanvas
            h={NIGHT_PHONE}
            draw={drawStatus}
            read={() => [true, NIGHT_CLOCK + (chapter.current > at("night") - 0.5 ? Math.floor(time.current) : 0), false]}
            light={() => 0.35 + 0.65 * awake()}
          />
        </Phone>
      </group>
      {[0, 1, 2].map((i) => (
        <Text key={i} ref={(z) => void (zs.current[i] = z)} font={FONT} fontSize={0.5} color={palette.mid}>
          z
        </Text>
      ))}
      {/* The lantern the ghost carries is the signal: it stays lit all night. */}
      <Ghost state={ghost} id={6} glow={1}>
        <Lantern />
      </Ghost>
      {Array.from({ length: 6 }, (_, i) => (
        <mesh key={i} ref={(f) => void (flies.current[i] = f)} userData={{ noShadow: true }}>
          <sphereGeometry args={[0.06, 8, 6]} />
          <meshBasicMaterial color={palette.signalGlow} />
        </mesh>
      ))}
      <Tree x={x0 - 11} z={-2.5} scale={1.1} seed={23} />
    </group>
  );
}
