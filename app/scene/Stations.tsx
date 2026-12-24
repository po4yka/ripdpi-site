import { Line, RoundedBox, Text } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { CHAPTERS } from "~/story/chapters";
import { opening } from "~/story/opening";
import { Board } from "./Board";
import { BoreInside, makeBore } from "./Bore";
import { Crow, type CrowState } from "./Crow";
import { burst, crossed } from "./Effects";
import { Ghost, Shadow, useGhostState } from "./Ghost";
import { arc, hash, local, pointer, radialTexture, since, smoothstep, toPointer, useChapter, useMaterials, usePalette, useSceneTime } from "./kit";
import {
  AppMark,
  BrickTower,
  CABLE_Y,
  Crate,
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
import { GHOST_AT } from "./outline";
import { GhostRequest, LostRequest, PlainRequest, REQUEST, tunnelRide, useRequestLine, wallBeat } from "./Request";
import { HOLES, ride, TUBE_R, TUNNEL, TUNNEL_LENGTH, WALL } from "./ride";
import { Tree } from "./Scenery";
import { drawDiagnostics, drawStatus, ScreenCanvas } from "./Screen";
import { finaleGhost } from "./shots";
import { cord, merged } from "./shapes";
import { placeInFrame, type Framed } from "./shots";
import { FONT, Tomb, TOMB_FRONT, TOMB_H, type TombState } from "./Tomb";
import { aimBeam, beam as beamUniforms, BEAM_GLSL, XrayName, XrayShell } from "./xray";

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
  const ghost = useGhostState({ position: [x0, GHOST_AT.y, GHOST_AT.z], scale: GHOST_AT.scale, still: true });
  const crow = useRef<CrowState>({ position: new THREE.Vector3(), flying: 0, head: 0, visible: false });

  const cracks = useRef(Infinity);
  const landed = useRef(Infinity);
  const landedAt = useRef(-Infinity);

  useFrame(() => {
    const p = local(chapter.current, at("rip"));
    const rise = smoothstep(0.06, 0.24, p);
    const glide = smoothstep(0.24, 0.42, p);
    const g = ghost.current;
    g.position.set(x0, mix(GHOST_AT.y, TOMB_H + 1.2, rise), mix(GHOST_AT.z, 0.4, rise)).lerp(REST.set(x0 + 4.6, 0.9, 1.6), glide);
    g.scale = mix(GHOST_AT.scale, 1, rise);
    g.open = opening.eyes;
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
      {/* Behind the caption, so its branches do not cross the letters. */}
      <Tree x={x0 - 10.6} z={-7} scale={1.34} />
    </group>
  );
}

/**
 * The wall (WallScene.kt). A brick wall with wire and a scanner stands between the apps and the open internet. The
 * plain packets of the apps roll to the wall; the scanner reads the name in them, and they stop. Ghosts pass through:
 * the same beam finds nothing in them.
 */
export function WallStation() {
  const palette = usePalette();
  const { ink, stone } = useMaterials();
  const time = useSceneTime();
  const x0 = station("wall");
  const wallX = x0 + 1;
  const beam = useRef<THREE.Group>(null!);
  const spot = useRef<THREE.SpotLight>(null!);
  const spotTarget = useRef<THREE.Object3D>(null!);
  useEffect(() => void (spot.current.target = spotTarget.current), []);
  const beamGeometry = useMemo(() => {
    // An open cone with its tip at the scanner, 7.6 long, pointing down.
    const g = new THREE.ConeGeometry(BEAM_R, BEAM, 40, 1, true);
    g.translate(0, -BEAM / 2, 0);
    return g;
  }, []);
  // The beam as a volume of light: faint at the lens, strongest near the ground, and soft at its sides. The sides are
  // those that the X-ray cuts along (see xray.tsx).
  const beamLight = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        uniforms: { ...beamUniforms, tint: { value: palette.danger } },
        vertexShader:
          "varying vec3 vWorld; varying float vAlong; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz; vAlong = 1.0 - uv.y; gl_Position = projectionMatrix * viewMatrix * w; }",
        fragmentShader: `uniform vec3 tint; varying vec3 vWorld; varying float vAlong;
          ${BEAM_GLSL}
          void main() {
            float side = smoothstep(0.0, 0.3 * vAlong, inBeam(vWorld));
            float a = 0.26 * mix(0.1, 1.0, vAlong * vAlong) * side * (1.0 - smoothstep(0.9, 1.0, vAlong));
            gl_FragColor = vec4(tint, a);
            #include <colorspace_fragment>
          }`,
      }),
    [palette],
  );
  useEffect(() => () => beamLight.dispose(), [beamLight]);
  const packets = useRef<(THREE.Group | null)[]>([]);
  const shells = useRef<(THREE.Mesh | null)[]>([]);
  const packetMats = useRef<(THREE.MeshStandardMaterial | null)[]>([]);
  const riders = [useGhostState({ position: [0, 0, 0], scale: 0.5 }), useGhostState({ position: [0, 0, 0], scale: 0.5 })];
  const cone = useRef<THREE.Mesh>(null!);
  const wasStopped = useRef([true, true]);
  // A packet stops with its face just short of the bricks, after a whole number of quarter turns.
  const stopX = wallX - 1.18 - SIDE / 2;
  const requestX = wallX - 1.18 - REQUEST_SIDE / 2;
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
  const request = useRequestLine();

  useFrame((frame, delta) => {
    const t = time.current;
    // The wall belongs to the one request that the story follows until that has died there; then the rest goes on.
    const { lock, clear } = wallBeat(request());
    // The scanner follows a packet up to the wall, reads it there, and sweeps back to the next one. Before the request
    // comes there is none, so it sweeps the ground.
    let turn = clear > 0.5 ? beam.current.rotation.z : -0.35 + Math.sin(t * 1.4) * 0.22;
    packets.current.forEach((pk, i) => {
      const shell = shells.current[i];
      if (!pk || !shell) return;
      const u = (t * PACE + 0.085 + i / 2) % 1;
      const run = Math.min(1, u / 0.42);
      const stopped = run >= 1;
      // A cube that rolls: a quarter turn for each of its sides, and its centre rises as it tips over an edge.
      const quarters = run * TURNS;
      const tip = (quarters % 1) * (Math.PI / 2);
      const x = mix(stopX - TURNS * SIDE, stopX, run);
      const z = 0.5 + i * 0.2;
      // It grows out of the apps and shrinks away at the wall: no packet appears or goes by a cut. It is small until it
      // is clear of the line of text at the foot of the frame, which must not stand on a light packet. The hit swells it
      // for a moment, by less than the gap to the bricks.
      const hit = 1 + 0.11 * smoothstep(0.42, 0.44, u) * (1 - smoothstep(0.44, 0.5, u));
      const size = hit * smoothstep(0, 0.05, u) * mix(0.45, 1, smoothstep(0.2, 0.6, run)) * (1 - smoothstep(0.72, 0.79, u)) * clear;
      pk.scale.setScalar(size);
      pk.position.set(x, BELT_Y + size * (SIDE / Math.SQRT2) * Math.sin(tip + Math.PI / 4), z);
      // Only the shell rolls: the name in it stays upright, so it can be read on the way.
      shell.rotation.z = -quarters * (Math.PI / 2);
      pk.visible = u < 0.79;
      const m = packetMats.current[i];
      // A stopped packet turns to the danger colour. It is large, so it is lit in it and does not bloom.
      const caught = smoothstep(0.93, 1, run);
      if (m) m.color.copy(palette.paper).lerp(palette.danger, caught);
      if (m) m.emissive.copy(palette.paper).multiplyScalar(0.2).lerp(palette.danger, caught).multiplyScalar(mix(1, 0.45, caught));
      if (stopped && !wasStopped.current[i] && clear > 0.5) burst(SPOT.set(x + SIDE / 2, BELT_Y + SIDE / 2, z), palette.dangerGlow, 9, { speed: 3.4, size: 0.13, gravity: 4, span: 0.8 });
      wasStopped.current[i] = stopped;
      if (u >= 0.23 && u < 0.73 && clear > 0.5) turn = Math.atan2(x - scanner.x, scanner.y - BELT_Y - SIDE / 2);
    });
    // The reader's pointer takes the scanner over while it moves. A scene that stands still gives it back, so the
    // picture that stays is the one that reads a packet, and has no frames to turn over: there the beam is set.
    const running = frame.frameloop === "always";
    if (running && pointer.idle < 3) {
      toPointer(frame, scanner, aim);
      turn = THREE.MathUtils.clamp(Math.atan2(aim.x, -aim.y), -1.2, 0.3);
    }
    // The scanner snaps to the request and holds it, whatever the pointer does, in a narrower beam.
    turn = mix(turn, Math.atan2(requestX - scanner.x, scanner.y - REQUEST_SIDE / 2), lock);
    turn = running ? THREE.MathUtils.damp(beam.current.rotation.z, turn, 6 + lock * 10, delta) : turn;
    beam.current.rotation.z = turn;
    // The beam is as long as it takes to reach the belt at its angle, or the ground past the end of the belt. The request
    // stands on the ground in front of the belt.
    const pastBelt = scanner.x + Math.tan(turn) * (scanner.y - BELT_Y) < wallX - 1.12 - BELT_L;
    const length = (scanner.y - (pastBelt ? 0 : BELT_Y * (1 - lock))) / Math.cos(turn);
    const narrow = 1 - 0.45 * lock;
    cone.current.scale.set(narrow, length / BEAM, narrow);
    aimBeam(scanner, SPOT.set(Math.sin(turn), -Math.cos(turn), 0), Math.atan((BEAM_R * narrow) / length), frame.camera.position);
    riders.forEach((r, i) => {
      // In step with the packets: a ghost goes through the beam while the packet under it is read.
      const u = (t * PACE + 0.902 + i * 0.5) % 1;
      const x = mix(x0 - 5, x0 + 7, u);
      r.current.position.set(x, 1.6 + Math.sin(u * Math.PI) * 1.2, 0.2 - i * 0.6);
      const inside = smoothstep(wallX - 2, wallX - 1.5, x) * (1 - smoothstep(wallX + 1, wallX + 1.7, x));
      r.current.phase = inside;
      r.current.lag = 0.8;
      // It comes out of the apps by a fade, and goes into the globe.
      r.current.fade = smoothstep(0, 0.08, u) * (1 - smoothstep(0.93, 1, u)) * clear;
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
      {/* The belt that brings the packets to the scanner: over the grass, and over the page's note at the foot. */}
      <RoundedBox args={[BELT_L, 0.2, 1.9]} radius={0.06} position={[wallX - 1.12 - BELT_L / 2, BELT_Y - 0.1, 0.6]} material={stone} />
      {[0.5, BELT_L / 2, BELT_L - 0.5].flatMap((dx) =>
        [-0.1, 1.3].map((z) => (
          <mesh key={`${dx}${z}`} position={[wallX - 1.12 - dx, (BELT_Y - 0.2) / 2, z]} material={ink}>
            <boxGeometry args={[0.14, BELT_Y - 0.2, 0.14]} />
          </mesh>
        )),
      )}
      {/* The scanner on top of the wall, and its red beam sweeping the belt in front of it. */}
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
          <mesh ref={cone} geometry={beamGeometry} material={beamLight} userData={{ noShadow: true, leaves: true }} />
          {/* In the lens: three.js puts a spot light one unit up when it has no place of its own. */}
          <spotLight ref={spot} position={[0, -0.14, 0]} color={palette.danger} intensity={260} distance={24} angle={0.2} penumbra={0.35} decay={1.8} />
          <object3D ref={spotTarget} position={[0, -7.6, 0]} />
        </group>
      </group>
      {[0, 1].map((i) => (
        <group key={i} ref={(g) => void (packets.current[i] = g)}>
          <RoundedBox ref={(m: THREE.Mesh | null) => void (shells.current[i] = m)} args={[SIDE, SIDE, SIDE]} radius={0.1} smoothness={3}>
            <XrayShell ref={(m) => void (packetMats.current[i] = m)} size={[SIDE, SIDE, SIDE]} />
          </RoundedBox>
          <XrayName size={[SIDE, SIDE, SIDE]} />
        </group>
      ))}
      {riders.map((r, i) => (
        <Ghost key={i} state={r} id={10 + i} small scanned />
      ))}
      <PlainRequest stopX={requestX} wallX={wallX} side={REQUEST_SIDE} />
      <Globe x={x0 + 7.5} />
    </group>
  );
}

/** The length of the scanner's beam cone before it is stretched to the ground. */
const BEAM = 7.6;
/** The radius of the beam where it meets the belt. */
const BEAM_R = 1.5;
/** The side of a plain packet, and the quarter turns it rolls before the wall. The name in it must read on a phone. */
const SIDE = 1.3;
const TURNS = 4;
/** The side of the request that the story follows: it rolls on the ground, in front of the belt. */
const REQUEST_SIDE = 0.8;
/** The top of the belt that the packets roll on, and its length. */
const BELT_Y = 0.95;
const BELT_L = TURNS * SIDE + SIDE + 0.5;
/** The rounds in a second that a packet and a ghost make at the wall. */
const PACE = 0.15;

const NOISE = "#%&*@!?$#%&";
/** How far to the left of the ghost of the Trouble scene its lens is, in world units (see `Lens`). */
const LENS_DX = 1.54;
/** How far over the hem of that ghost the middle of the lens is. */
const LENS_DY = 0.7;
/** How far along its span each torn end of the line reaches, and the height at which the two hang. */
const TORN = 0.42;
const GAP_Y = 1.05;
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
  const board = useRef(REQUEST);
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
    board.current = under ? NOISE : REQUEST;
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
        <mesh position={[0, 0.05, 0]} userData={{ leaves: true }}>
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
  // The gap in the line, halfway to that lamp, where the torn ends hang.
  const gapX = (posts[BREAK - 1]! + posts[BREAK]!) / 2;
  const lamps = useRef<(LampLight | null)[]>([]);
  const signalLight = useRef<THREE.PointLight>(null!);
  const dangerLight = useRef<THREE.PointLight>(null!);
  const ghost = useGhostState({ position: [x0 - 4, LAMP_Y - LENS_DY, 0.8], scale: 0.7 });
  const lampAt = useMemo(() => new THREE.Vector3(), []);
  const near = useMemo(() => new THREE.Vector2(), []);
  const sparked = useRef<number | null>(null);
  const torn = useRef<THREE.MeshBasicMaterial>(null!);
  const gapGlow = useRef<THREE.MeshBasicMaterial>(null!);
  const glowMap = useMemo(() => radialTexture(), []);
  useEffect(() => () => glowMap.dispose(), [glowMap]);
  const found = useRef(0);
  const cables = useMemo(() => {
    const sag = (a: number, b: number, broken: 0 | 1 | 2) => {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 16; i++) {
        const u = i / 16;
        if (broken === 1 && u > TORN) break;
        if (broken === 2 && u < 1 - TORN) continue;
        const hang = broken ? (broken === 1 ? (u / TORN) ** 2 * -1 : ((1 - u) / TORN) ** 2 * -1) : 0;
        pts.push(new THREE.Vector3(mix(a, b, u), CABLE_Y - Math.sin(u * Math.PI) * 0.45 + hang, 0));
      }
      return pts;
    };
    // A torn end: the strands of the cable spread apart.
    const frayed = (end: THREE.Vector3, before: THREE.Vector3) =>
      [0, 1, 2, 3].map((k) => {
        const out = end.clone().sub(before).normalize();
        const away = new THREE.Vector3(Math.cos(k * 1.9) * 0.14, Math.sin(k * 2.3) * 0.08, Math.sin(k * 1.9) * 0.14);
        const tip = end.clone().addScaledVector(out, 0.22 + hash(k + 3) * 0.14).add(away);
        return cord([end, end.clone().lerp(tip, 0.5).addScaledVector(away, -0.25), tip], 0.024, 6, 5);
      });
    const span = (pts: THREE.Vector3[]) => cord(pts, 0.036, 32, 8);
    const live: THREE.BufferGeometry[] = [span(sag(x0 - 6.8, posts[0]!, 0))];
    // The spans past the break carry nothing: they are dull, not the colour of the signal.
    const dead: THREE.BufferGeometry[] = [span(sag(posts[posts.length - 1]!, x0 + 6.8, 0))];
    const ends: THREE.BufferGeometry[] = [];
    for (let i = 0; i < posts.length - 1; i++) {
      if (i !== BREAK - 1) {
        (i < BREAK ? live : dead).push(span(sag(posts[i]!, posts[i + 1]!, 0)));
        continue;
      }
      const near = sag(posts[i]!, posts[i + 1]!, 1);
      const far = sag(posts[i]!, posts[i + 1]!, 2);
      live.push(span(near));
      dead.push(span(far));
      ends.push(...frayed(near[near.length - 1]!, near[near.length - 2]!), ...frayed(far[0]!, far[1]!));
    }
    return { live: merged(live), dead: merged(dead), ends: merged(ends) };
  }, [x0]); // eslint-disable-line react-hooks/exhaustive-deps -- posts derive from x0
  useEffect(() => () => Object.values(cables).forEach((g) => g.dispose()), [cables]);

  // The ghost holds the lens at its left side: the walk puts the lens on each lamp in turn and ends on the gap. It starts
  // right of the device, so it does not hide the screen, and ends well before the camera leaves (at 0.6), so the reader
  // sees what it found.
  const lensAt = () => mix(posts[0]! - 0.95, gapX, smoothstep(0, 0.42, local(chapter.current, at("trouble"))));
  const testedFrom = (lensX: number) => (i: number) =>
    i < BREAK ? smoothstep(posts[i]! - 0.9, posts[i]! - 0.1, lensX) : i === BREAK ? smoothstep(gapX - 0.6, gapX - 0.05, lensX) : 0;

  useFrame((frame) => {
    const lensX = lensAt();
    const gx = lensX + LENS_DX;
    const tested = testedFrom(lensX);
    found.current = tested(BREAK);
    // The strongest red of the frame is the gap, and it stands out a little before the ghost gets there.
    const beatRed = 1 + 0.15 * Math.sin(time.current * 3);
    torn.current.color.copy(palette.danger).lerp(palette.dangerGlow, found.current);
    gapGlow.current.opacity = (0.2 + 0.6 * found.current) * beatRed;
    lamps.current.forEach((lamp, i) => {
      if (!lamp) return;
      let on = tested(i);
      // The reader can test the line before the ghost does: a lamp under the pointer shows what it carries.
      // Past the break nothing arrives, so those lamps stay dark.
      if (pointer.idle < 4 && i <= BREAK) {
        on = Math.max(on, 1 - smoothstep(0.08, 0.2, toPointer(frame, lampAt.set(posts[i]!, LAMP_Y, 0), near).length()));
      }
      // Seen from the end of the route the line is live: every lamp carries the signal.
      lamp.light(i === BREAK && arc.finale === 0 ? palette.dangerGlow : palette.signalGlow, Math.max(on, arc.finale));
    });
    // One signal light rides the last lit lamp; the break has its own red light.
    let last = 0;
    for (let i = 1; i < BREAK; i++) if (tested(i) > 0.5) last = i;
    // Under the lamp, clear of the ghost that floats over it: any nearer and its hem burns out.
    signalLight.current.position.set(posts[last]!, 2, 0.9);
    signalLight.current.intensity = 11 * tested(0);
    dangerLight.current.intensity = (6 + 42 * found.current) * (1 - arc.finale);
    const g = ghost.current;
    // It leans the way it goes: forward as the reader scrolls on, back as the reader scrolls back, not at all at rest.
    const step = gx - g.position.x;
    g.lag = Math.abs(step) > 1e-4 ? Math.sign(step) * 0.5 : 0;
    // Beside the line, not over it, where the caption stands. The lens follows the torn end down.
    g.position.set(gx, LAMP_Y - LENS_DY - (LAMP_Y - GAP_Y) * smoothstep(posts[BREAK - 1]! + 0.2, gapX, lensX), 0.8);
    // The loose end spits a few sparks now and then, while the camera is here.
    const beat = Math.floor(time.current / 4.8);
    if (sparked.current !== null && beat !== sparked.current && Math.abs(chapter.current - at("trouble") - 0.4) < 0.7) {
      burst(SPOT.set(gapX - 0.3, GAP_Y, 0), palette.dangerGlow, 5, { speed: 1.8, size: 0.08, span: 0.6 });
    }
    sparked.current = beat;
  });

  return (
    <group>
      {/* The device shows what the walk finds: a probe for each post up to the break. A portrait screen sees only the
          middle of the line, so there the device stands in front of it. */}
      <group position={tall ? [x0 - 1.3, 0, 4.5] : [x0 - 6.9, 0, 0.6]} rotation-y={tall ? 0.06 : 0.16}>
        <Phone x={0} h={3.7}>
          <ScreenCanvas h={3.7} draw={drawDiagnostics} read={() => [posts.filter((_, i) => testedFrom(lensAt())(i) > 0.5).length]} />
        </Phone>
      </group>
      <LostRequest x={gapX} side={REQUEST_SIDE} tall={tall} found={found} />
      <mesh geometry={cables.live}>
        <meshStandardMaterial color={palette.signal} emissive={palette.signal} emissiveIntensity={0.75} roughness={0.5} />
      </mesh>
      <mesh geometry={cables.dead} material={ink} />
      {/* The torn ends glow, with a haze of red between them. */}
      <mesh geometry={cables.ends} userData={{ noShadow: true }}>
        <meshBasicMaterial ref={torn} color={palette.danger} />
      </mesh>
      <mesh position={[gapX, GAP_Y, 0.1]} scale={2.6} userData={{ noShadow: true }}>
        <planeGeometry />
        <meshBasicMaterial ref={gapGlow} color={palette.dangerGlow} map={glowMap} transparent opacity={0} depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      {posts.map((px, i) => (
        <LampPost key={i} x={px} lamp={(l) => void (lamps.current[i] = l)} />
      ))}
      <pointLight ref={signalLight} color={palette.signal} distance={8} decay={1.6} intensity={0} />
      <pointLight ref={dangerLight} position={[gapX, GAP_Y, 0.9]} color={palette.danger} distance={8} decay={1.6} intensity={0} />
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
 * in the wall. At the end of the chapter the camera rides it too (see ride.ts).
 */
export function ConnectStation() {
  const palette = usePalette();
  const { ink } = useMaterials();
  const chapter = useChapter();
  const time = useSceneTime();
  const x0 = station("connect");
  const wallX = WALL.x;
  const lights = useRef<(THREE.PointLight | null)[]>([]);
  const tube = useRef<THREE.Mesh>(null!);
  const curve = TUNNEL;
  const bore = useMemo(() => makeBore(), []);
  const geometry = useMemo(() => new THREE.TubeGeometry(curve, 160, TUBE_R, 40, false), [curve]);
  const carts = useRef<(THREE.Group | null)[]>([]);
  const glass = useMemo(() => glassMaterial(palette.signalGlow, 0.1, 0.7), [palette]);
  useEffect(() => () => glass.dispose(), [glass]);
  const riders = [0, 1, 2, 3].map(() => useGhostState({ position: [0, 0, 0], scale: RIDER, still: true })); // eslint-disable-line react-hooks/rules-of-hooks -- fixed count
  const presser = useGhostState({ position: [x0 - PRESSER_X, 0.9, 1.2] });
  const spark = useRef<THREE.Mesh>(null!);
  const tip = useRef<THREE.Mesh>(null!);
  const holes = useRef<(THREE.Mesh | null)[]>([]);
  // Where the tunnel goes into the wall and comes out of it: a ring opens on each face as the tunnel gets there.
  const holeAt = HOLES;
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
  const request = useRequestLine();

  useFrame(() => {
    const p = local(chapter.current, at("connect"));
    const named = tunnelRide(request());
    const pressed = smoothstep(0.08, 0.16, p);
    const grown = smoothstep(0.16, 0.5, p);
    // A tap on the device presses its button and sends one bright packet as far as the tunnel has grown.
    const sent = since(time.current, tapped.current) / 1.8;
    spark.current.visible = sent < Math.min(1, grown);
    if (spark.current.visible) curve.getPointAt(sent, spark.current.position);
    geometry.setDrawRange(0, Math.floor((geometry.index?.count ?? 0) * grown));
    tube.current.visible = grown > 0.01;
    lights.current.forEach((l, i) => l && (l.intensity = (i === 0 ? pressed : smoothstep(i * 0.3, i * 0.3 + 0.3, grown)) * (22 - 12 * ride.on)));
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
      // While the camera rides, the ghosts fly ahead of it and look back. They change places while they are clear.
      const lead = ride.on > 0.5;
      const u = lead ? Math.min(1, ride.u + (1.9 + i * 1.15) / TUNNEL_LENGTH) : (time.current * 0.1 + i / 4) % 1;
      const s = r.current;
      // A rider comes out of the device and goes into the globe by a fade, and rides only the tunnel that is there.
      s.fade = smoothstep(0, 0.1, u) * (1 - smoothstep(0.9, 1, u)) * (lead ? 1 : smoothstep(u, u + 0.06, grown)) * Math.abs(ride.on * 2 - 1);
      // The request with the name goes first, alone; the others follow when it is through, or lead the camera on the ride.
      if (!lead) s.fade *= smoothstep(0.87, 0.9, named);
      const pt = curve.getPointAt(u, SPOT);
      const cart = carts.current[i]!;
      s.scale = lead ? LEADER : RIDER;
      // One left, one right: the way ahead stays open between them.
      const aside = lead ? (i % 2 ? 0.2 : -0.2) : 0;
      cart.position.set(pt.x, pt.y - RIDER_MIDDLE * s.scale + (lead ? Math.sin(time.current * 1.7 + i * 2) * 0.04 - 0.06 : 0), aside);
      cart.rotation.y = lead ? -Math.PI / 2 + aside * 1.6 : 0;
      s.lag = lead ? 0 : 0.8;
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
      <BoreInside tube={geometry} bore={bore} />
      <BrickTower x={wallX} h={WALL.h} bore={bore} />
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
        <group key={i} ref={(g) => void (carts.current[i] = g)}>
          <Ghost state={r} id={20 + i} small />
        </group>
      ))}
      <GhostRequest curve={curve} wallX={wallX} />
      <Ghost state={presser} id={5} />
      <Globe x={x0 + 7.4} />
    </group>
  );
}

/** The size of the ghosts that ride in the tunnel, the same with the camera among them, and the middle of a ghost over its hem. */
const RIDER = 0.24;
const LEADER = 0.13;
const RIDER_MIDDLE = 1.4;
/** How far left of the station the ghost that taps waits: at full reach it stands beside the button, not over it. */
const PRESSER_X = 7.45;

/** The rows of the device's screen, from its middle. */
const ROWS = [0.95, 0, -0.95];
/** The relay's server: its size, and the height of its middle when it stands in the crate and when it is out of it. */
const SERVER = { w: 1.5, h: 1.7, d: 0.9, in: 0.7, out: 2.05 };

/**
 * The relay (ReadyScene.kt), as the path it makes: the device, the relay that the reader brings, and the open
 * internet. The scroll drives it. The crate opens and the relay's server rises out of it; a server, a route and a pair
 * of controls go to their rows on the device; then the line runs from the device to the relay, and on to the globe.
 */
export function RelayStation() {
  const palette = usePalette();
  const { ink, paper } = useMaterials();
  const chapter = useChapter();
  const time = useSceneTime();
  // A tall screen sees a narrow slice, so there the three stand closer together.
  const step = useThree((s) => (s.size.width > s.size.height ? 5.4 : 3.4));
  const x0 = station("relay");
  const relayX = x0 + 0.6;
  const phoneX = relayX - step;
  const globeX = relayX + step;
  const phoneH = 4.2;
  const lid = useRef<THREE.Group>(null!);
  const server = useRef<THREE.Group>(null!);
  const items = useRef<(THREE.Group | null)[]>([]);
  const marks = useRef<(THREE.Mesh | null)[]>([]);
  const lines = useRef<(THREE.Mesh | null)[]>([]);
  const tip = useRef<THREE.Mesh>(null!);
  const light = useRef<THREE.PointLight>(null!);
  const leds = useMemo(() => new THREE.MeshBasicMaterial({ color: palette.ink }), [palette]);
  useEffect(() => () => leds.dispose(), [leds]);
  const ghost = useGhostState({ position: [x0 - 7.2, 1, 0.6], scale: 0.7, look: 1 });
  const riders = [useGhostState({ position: [0, 0, 0], scale: RIDER, still: true }), useGhostState({ position: [0, 0, 0], scale: RIDER, still: true })];

  // The two spans of the line: from the side of the device to the relay, and from the relay to the globe.
  const spans = useMemo(() => {
    const span = (a: number, b: number) =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(a, 2.2, 0),
        new THREE.Vector3(mix(a, b, 0.5), 2.95, 0),
        new THREE.Vector3(b, 2.3, 0),
      ]);
    return [span(phoneX + (phoneH * 0.55) / 2, relayX - SERVER.w / 2), span(relayX + SERVER.w / 2, globeX - 1.1)].map((curve) => ({
      curve,
      tube: new THREE.TubeGeometry(curve, 64, 0.075, 10, false),
    }));
  }, [phoneX, relayX, globeX]);
  useEffect(() => () => spans.forEach((s) => s.tube.dispose()), [spans]);

  useFrame(() => {
    const p = local(chapter.current, at("relay"));
    // The lid stands up behind the relay.
    lid.current.rotation.z = 1.9 * smoothstep(0, 0.1, p);
    server.current.position.y = mix(SERVER.in, SERVER.out, smoothstep(0.05, 0.18, p));
    items.current.forEach((item, i) => {
      if (!item) return;
      const f = smoothstep(0.12 + i * 0.05, 0.24 + i * 0.05, p);
      const row = phoneH / 2 + 0.05 + ROWS[i]!;
      item.position.set(mix(relayX, phoneX - 0.3, f), mix(SERVER.out, row, f) + Math.sin(f * Math.PI) * 1.4, mix(0.6, 0.36, f));
      item.scale.setScalar(1.45 * smoothstep(0, 0.2, f));
      marks.current[i]?.scale.setScalar(smoothstep(0.9, 1, f));
    });
    const grown = [smoothstep(0.26, 0.36, p), smoothstep(0.36, 0.48, p)];
    lines.current.forEach((line, i) => {
      if (!line) return;
      const total = line.geometry.index?.count ?? 0;
      line.geometry.setDrawRange(0, Math.floor(total * grown[i]!));
      line.visible = grown[i]! > 0.01;
    });
    // A bright point leads the line while it grows.
    const lead = grown[0]! < 1 ? 0 : 1;
    spans[lead]!.curve.getPointAt(grown[lead]!, tip.current.position);
    tip.current.scale.setScalar(smoothstep(0, 0.05, grown[0]!) * (1 - smoothstep(0.95, 1, grown[1]!)));
    // The relay comes alive when the line reaches it.
    const live = smoothstep(0.7, 1, grown[0]!);
    leds.color.copy(palette.mid).lerp(palette.signalGlow, live);
    light.current.intensity = 5 + 17 * live;
    riders.forEach((r, i) => {
      const u = (time.current * 0.16 + i / 2) % 1;
      const half = u < 0.5 ? 0 : 1;
      const v = u * 2 - half;
      const s = r.current;
      const pt = spans[half]!.curve.getPointAt(v, SPOT);
      s.position.set(pt.x, pt.y - 0.12, 0.05);
      s.lag = 0.8;
      // It rides only a line that is whole, and goes into the relay and into the globe by a fade.
      s.fade = smoothstep(0, 0.12, v) * (1 - smoothstep(0.88, 1, v)) * smoothstep(0.95, 1, grown[half]!);
    });
  });

  return (
    <group>
      {/* Turned, so the lid opens to the back and the line has a clear way through. */}
      <group position={[relayX, 0, 0]} rotation-y={-Math.PI / 2}>
        <Crate x={0} lid={lid} />
      </group>
      {/* The relay: a server of three units, with vents and lamps. */}
      <group ref={server} position={[relayX, SERVER.in, 0]}>
        <RoundedBox args={[SERVER.w, SERVER.h, SERVER.d]} radius={0.07} material={paper} />
        {[0.53, 0, -0.53].map((y) => (
          <group key={y} position={[0, y, SERVER.d / 2 + 0.01]}>
            <mesh material={ink}>
              <boxGeometry args={[SERVER.w - 0.18, 0.4, 0.03]} />
            </mesh>
            {[0.09, -0.09].map((dy) => (
              <mesh key={dy} position={[-0.2, dy, 0.025]}>
                <planeGeometry args={[0.72, 0.06]} />
                <meshBasicMaterial color={palette.mid} />
              </mesh>
            ))}
            <mesh position={[0.46, 0, 0.03]} material={leds} userData={{ noShadow: true }}>
              <circleGeometry args={[0.1, 20]} />
            </mesh>
          </group>
        ))}
      </group>
      <pointLight ref={light} position={[relayX, 2.6, 1.8]} color={palette.signal} distance={8} decay={1.6} intensity={0} />
      {spans.map(({ tube }, i) => (
        <mesh key={i} ref={(m) => void (lines.current[i] = m)} geometry={tube} visible={false} userData={{ noShadow: true }}>
          <meshBasicMaterial color={palette.signalGlow} />
        </mesh>
      ))}
      <mesh ref={tip} scale={0} userData={{ noShadow: true }}>
        <sphereGeometry args={[0.18, 12, 8]} />
        <meshBasicMaterial color={palette.signalGlow} />
      </mesh>
      <Phone x={phoneX} h={phoneH}>
        {ROWS.map((y) => (
          <mesh key={y} position={[0, y - 0.42, 0]}>
            <planeGeometry args={[1.7, 0.03]} />
            <meshBasicMaterial color={palette.mid} />
          </mesh>
        ))}
      </Phone>
      {/* A server. The three are unlit, as the signs of the apps are: they must read on a dark screen. */}
      <group ref={(g) => void (items.current[0] = g)} scale={0}>
        <RoundedBox args={[0.7, 0.42, 0.12]} radius={0.04}>
          <meshBasicMaterial color={palette.paper} />
        </RoundedBox>
        {[0.09, -0.09].map((y) => (
          <mesh key={y} position={[0, y, 0.065]}>
            <planeGeometry args={[0.46, 0.05]} />
            <meshBasicMaterial color={palette.ink} />
          </mesh>
        ))}
      </group>
      {/* A route with two ends. */}
      <group ref={(g) => void (items.current[1] = g)} scale={0}>
        <mesh>
          <boxGeometry args={[0.5, 0.06, 0.06]} />
          <meshBasicMaterial color={palette.paper} />
        </mesh>
        {[-0.28, 0.28].map((x) => (
          <mesh key={x} position={[x, 0, 0]}>
            <sphereGeometry args={[0.12, 16, 12]} />
            <meshBasicMaterial color={palette.paper} />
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
            <mesh>
              <boxGeometry args={[0.7, 0.05, 0.05]} />
              <meshBasicMaterial color={palette.paper} />
            </mesh>
            <mesh position={[knob!, 0, 0]}>
              <sphereGeometry args={[0.1, 16, 12]} />
              <meshBasicMaterial color={palette.paper} />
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
          <sphereGeometry args={[0.13, 16, 12]} />
          <meshBasicMaterial color={palette.signalGlow} />
        </mesh>
      ))}
      <Ghost state={ghost} id={8} />
      {riders.map((r, i) => (
        <Ghost key={i} state={r} id={30 + i} small />
      ))}
      <Globe x={globeX} />
    </group>
  );
}

/** The seconds that the phone has been connected when the night begins: since the evening. */
const NIGHT_CLOCK = 7 * 3600 + 48 * 60 + 12;
/** The height of the phone, and where it stands in the frame for the reader. */
const NIGHT_PHONE = 2.6;
const HERO: Record<"wide" | "tall", Framed> = {
  // Between the caption and the note.
  wide: { right: -0.6, up: -0.25, share: 0.47 },
  // Over the note.
  tall: { right: -0.42, up: -0.3, share: 0.34 },
};
/** Where it sleeps, from the station, and how far it is turned away. */
const ASLEEP = new THREE.Vector3(-6.5, 0, 0);
const ASLEEP_TURN = 0.9;

/**
 * The night watch (NightScene.kt), at the grave of DPI. The phone sleeps and stays connected; then it wakes, comes
 * forward and turns to the reader, near enough to read. As the camera turns back along the route it goes to sleep again,
 * out of the way of the last view. The ghost keeps its round with a lantern.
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
  const awake = () => smoothstep(0.02, 0.3, chapter.current - at("night")) * (1 - smoothstep(0, 0.35, arc.finale));

  useFrame((frame) => {
    const t = time.current;
    const g = ghost.current;
    const u = (Math.sin(t * 0.3) + 1) / 2;
    // On a portrait screen the phone stands left of the round, so the ghost shows beside it.
    g.position.set(mix(x0 + (tall ? 0.4 : -1.5), x0 + 2.5, u), 1.1, 1.6);
    g.lag = Math.cos(t * 0.3) * 0.5 * (1 - arc.finale);
    // At the end it leaves its round and stands beside the words, in front of the route it kept.
    const spot = finaleGhost(frame.size.width / frame.size.height, frame.size.height);
    g.position.lerp(SPOT.set(spot.x, 0.7, spot.z), arc.finale);
    g.scale = mix(1, spot.scale, arc.finale);
    zs.current.forEach((z, i) => {
      if (!z) return;
      const k = (t * 0.35 + i / 3) % 1;
      z.position.set(x0 - 6.5 + k * 0.8, 3.2 + k * 2.2, 0.3);
      z.scale.setScalar(0.5 + k * 0.5);
      // Each letter comes out of the phone and thins away as it rises.
      // Flat letters: they go before the camera has turned to their edge.
      z.fillOpacity = smoothstep(0, 0.15, k) * (1 - k) * 0.9 * (1 - awake()) * Math.max(0, 1 - 3 * arc.finale);
    });
    // The way of the phone: from its sleep at the side to the reader, and back.
    const c = chapter.current - at("night");
    const wake = awake();
    const aspect = size.width / size.height;
    const turn = placeInFrame(at("night"), aspect, c, NIGHT_PHONE, HERO[tall ? "tall" : "wide"], SPOT);
    // The phone is placed by its foot, and hangs in the air as the ghosts do.
    SPOT.y += Math.sin(t * 0.9) * 0.03 - NIGHT_PHONE / 2 - 0.05;
    phone.current.position.copy(ASLEEP).setX(x0 + ASLEEP.x).lerp(SPOT, wake);
    phone.current.rotation.y = mix(ASLEEP_TURN, turn, wake);
    // Fireflies drift over the grave and glow in turn.
    flies.current.forEach((f, i) => {
      if (!f) return;
      f.position.set(
        x0 - 4 + hash(i + 40) * 12 + Math.sin(t * 0.3 + i * 1.7) * 1.2,
        0.9 + hash(i + 50) * 2.6 + Math.sin(t * 0.5 + i * 2.3) * 0.4,
        -1 + hash(i + 60) * 3.5,
      );
      // The last camera stands among them: there they are blots, so they go out.
      f.scale.setScalar((0.4 + 0.6 * (0.5 + 0.5 * Math.sin(t * 1.3 + i * 2.9))) * (1 - arc.finale));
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
      {/* It throws no moon shadow: in the last shot its branches would lie as scratches over the ghost's face. */}
      <Tree x={x0 - 12.5} z={-7} scale={1.35} seed={23} far />
    </group>
  );
}
