import { RoundedBox, Text } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { useReducedMotion } from "~/lib/environment";
import { CHAPTERS } from "~/story/chapters";
import { burst, crossed } from "./Effects";
import { Gate, GATE_LAMP_Y, useGateParts, type GateState } from "./Gate";
import { smoothstep, useChapter, usePalette, useSceneTime } from "./kit";
import { Globe } from "./Props";
import { FONT } from "./Tomb";

const INDEX = CHAPTERS.findIndex((c) => c.id === "barrier");
const X0 = CHAPTERS[INDEX]!.station;

/** Where the three barriers and the globe stand, from the station. */
const GATES = [-5.5, -1.1, 4] as const;
const GLOBE = 9.2;
/** A packet stops with its front this far before the middle of a barrier, just short of the door. */
const STOP = 0.55;

/** The two halves of the name and the decoy: how wide each block is. */
const HEAD = 1.27;
const TAIL = 1.8;
const WHOLE = HEAD + TAIL;
const DECOY = 1.25;
const HEIGHT = 0.74;
const DEPTH = 0.4;
const LETTERS = 0.38;
/** The height of the road over the ground, and how high a half jumps to change its place. */
const ROAD = 1.5;
const HOP = 0.95;

/** The moment that the still picture shows: the halves stand apart, and the first barrier has found no match. */
const STILL = 0.243;

type Key = readonly [p: number, value: number];

/** The value at `p` on a line of keys, eased from each key to the next. */
function track(keys: readonly Key[], p: number): number {
  let i = 0;
  while (i < keys.length - 2 && p > keys[i + 1]![0]) i++;
  const [a, b] = [keys[i]!, keys[i + 1]!];
  return a[1] + (b[1] - a[1]) * smoothstep(a[0], b[0], p);
}

/** 1 between two moments of the chapter, with short ramps. */
const during = (from: number, to: number, p: number, ramp = 0.008) => smoothstep(from - ramp, from, p) * (1 - smoothstep(to, to + ramp, p));

// The places of a packet that stands with its front at `front`: its halves in their order, and in the wrong order.
const head = (front: number) => front - TAIL - HEAD / 2;
const tail = (front: number) => front - TAIL / 2;
const headFirst = (front: number) => front - HEAD / 2;
const tailLast = (front: number) => front - HEAD - TAIL / 2;

const [A, B, C] = [GATES[0] - STOP, GATES[1] - STOP, GATES[2] - STOP];
const RECOIL = 0.3;
/** The whole packet waits here while the decoy goes first. */
const WAIT = C - DECOY - 0.1;
/** Here it stands whole in front of the globe. */
const DOOR = GLOBE - 1.15;

// The three moves are steps of the app's packet strategies: split; disorder, where a later part arrives first; and
// fake, a copy that lives too short to get to the server.
const HEAD_X: readonly Key[] = [
  [-0.3, -11.1], [0.03, head(A)], [0.085, head(A)], [0.105, head(A) - RECOIL], [0.125, head(A) - RECOIL], [0.155, head(A) - RECOIL - 0.1],
  [0.255, head(A) - RECOIL - 0.1], [0.31, head(B)], [0.315, head(B)], [0.345, headFirst(B)],
  [0.38, headFirst(B)], [0.41, headFirst(WAIT) - 1], [0.445, head(WAIT)], [0.495, head(WAIT)], [0.535, head(DOOR)], [0.545, head(DOOR)], [0.57, GLOBE - 0.3],
];
const TAIL_X: readonly Key[] = [
  [-0.3, -10.6], [0.03, tail(A)], [0.085, tail(A)], [0.105, tail(A) - RECOIL], [0.125, tail(A) - RECOIL], [0.155, tail(A) - 0.05],
  [0.245, tail(A) - 0.05], [0.295, tail(B)], [0.315, tail(B)], [0.345, tailLast(B)],
  [0.385, tailLast(B)], [0.445, tail(WAIT)], [0.495, tail(WAIT)], [0.535, tail(DOOR)], [0.545, tail(DOOR)], [0.57, GLOBE - 0.3],
];
const DECOY_X: readonly Key[] = [[0.435, WAIT - DECOY / 2], [0.46, C - DECOY / 2], [0.485, C - DECOY / 2], [0.525, GATES[2] + 2]];

/** One reading: when, and the span that the light crosses. */
interface Reading {
  gate: number;
  from: number;
  to: number;
  start: number;
  end: number;
}
const READINGS: readonly Reading[] = [
  { gate: 0, from: 0.035, to: 0.08, start: A - WHOLE, end: A },
  { gate: 0, from: 0.165, to: 0.19, start: head(A) - RECOIL - 0.1 - HEAD / 2, end: head(A) - RECOIL - 0.1 + HEAD / 2 },
  { gate: 0, from: 0.198, to: 0.225, start: tail(A) - 0.05 - TAIL / 2, end: tail(A) - 0.05 + TAIL / 2 },
  { gate: 1, from: 0.35, to: 0.373, start: B - WHOLE, end: B },
  { gate: 2, from: 0.463, to: 0.478, start: C - DECOY, end: C },
];
/** When each barrier finds no match. Its door goes down right after. */
const CLEAR = [0.23, 0.376, 0.48] as const;
/** When each barrier starts to look. */
const LOOKS = [-0.02, 0.33, 0.445] as const;

/** The scanner's line of light, brightest at its front edge, with the light that it trails. */
function lineTexture(): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 4;
  const g = canvas.getContext("2d")!;
  const fall = g.createLinearGradient(0, 0, 64, 0);
  fall.addColorStop(0, "#000");
  fall.addColorStop(0.8, "#666");
  fall.addColorStop(0.84, "#fff");
  fall.addColorStop(1, "#fff");
  g.fillStyle = fall;
  g.fillRect(0, 0, 64, 4);
  return new THREE.CanvasTexture(canvas);
}

type Label = { fillOpacity: number };
const SPOT = new THREE.Vector3();

/**
 * The barriers (BarrierScene.kt), told by what a packet strategy does. The first barrier reads the name on a packet
 * and refuses it. The packet splits, and the barrier finds the name in neither half. The next one gets the halves in
 * the wrong order. The last one reads a decoy that goes first and fades away. The whole packet gets to the globe.
 */
export function BarrierStation() {
  const palette = usePalette();
  const chapter = useChapter();
  const time = useSceneTime();
  const still = useReducedMotion();
  const parts = useGateParts();
  const gates = useMemo(() => GATES.map(() => ({ current: { looks: 0, refused: 0, clear: 0, open: 0 } as GateState })), []);
  const packet = useRef<THREE.Group>(null!);
  const halves = useRef<(THREE.Group | null)[]>([]);
  const decoy = useRef<THREE.Group>(null!);
  const decoyLabel = useRef<Label | null>(null);
  const line = useRef<THREE.Mesh>(null!);
  const beam = useRef<THREE.Mesh>(null!);
  const marks = useRef([...CLEAR, 0.085, 0.56].map(() => ({ current: Infinity })));

  const own = useMemo(() => {
    const fan = new THREE.BufferGeometry();
    fan.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
    const box = new THREE.BoxGeometry(DECOY, HEIGHT, DEPTH);
    const edges = new THREE.EdgesGeometry(box);
    const scan = lineTexture();
    return {
      fan,
      box,
      edges,
      scan,
      paper: new THREE.MeshStandardMaterial({ color: palette.paper, emissive: palette.paper, roughness: 0.8 }),
      line: new THREE.MeshBasicMaterial({ color: palette.dangerGlow, alphaMap: scan, transparent: true, depthWrite: false }),
      light: new THREE.MeshBasicMaterial({ color: palette.danger, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
      veil: new THREE.MeshBasicMaterial({ color: palette.stone, transparent: true, depthWrite: false }),
      outline: new THREE.LineBasicMaterial({ color: palette.nightLight, transparent: true }),
    };
  }, [palette]);
  useEffect(() => () => Object.values(own).forEach((o) => o.dispose()), [own]);

  useFrame(() => {
    const p = still ? STILL : THREE.MathUtils.clamp(chapter.current - INDEX, -0.3, 1);
    const bob = Math.sin(time.current * 1.3) * 0.035;

    // The packet comes out of the globe of the tunnel before it, and goes into the globe at the end of the road.
    const [h, t] = halves.current as [THREE.Group, THREE.Group];
    const there = smoothstep(-0.3, -0.22, p) * (1 - smoothstep(0.55, 0.572, p));
    packet.current.visible = there > 0.01;
    const rise = smoothstep(0.54, 0.565, p) * 0.8;
    const y = ROAD + bob + rise;
    // The head jumps over the tail in front of it. Behind the second barrier the tail jumps back, and the head makes
    // room at the back: a jump to the front would hit the arch.
    const over = Math.sin(smoothstep(0.315, 0.345, p) * Math.PI);
    const back = Math.sin(smoothstep(0.41, 0.445, p) * Math.PI);
    h.position.set(track(HEAD_X, p), y + over * HOP, (over - back) * 0.45);
    t.position.set(track(TAIL_X, p), y + back * HOP * 0.7, 0);
    h.scale.setScalar(there);
    t.scale.setScalar(there);

    const refused = smoothstep(0.078, 0.086, p) * (1 - smoothstep(0.125, 0.15, p));
    own.paper.color.copy(palette.paper).lerp(palette.danger, refused);
    own.paper.emissive.copy(palette.paper).multiplyScalar(0.5).lerp(palette.danger, refused * 0.8);

    // The decoy comes out of the packet and fades behind the last barrier.
    const faint = smoothstep(0.437, 0.446, p) * (1 - smoothstep(0.505, 0.525, p));
    decoy.current.visible = faint > 0.01;
    decoy.current.position.set(track(DECOY_X, p), ROAD + bob + Math.sin(smoothstep(0.43, 0.46, p) * Math.PI) * HOP, 0);
    own.veil.opacity = faint * 0.3;
    own.outline.opacity = faint;
    if (decoyLabel.current) decoyLabel.current.fillOpacity = faint;

    // The light of the scanner runs along what stands at the barrier, left to right, as the eye reads it.
    const reading = READINGS.find((r) => p >= r.from && p <= r.to);
    line.current.visible = beam.current.visible = !!reading;
    if (reading) {
      const x = reading.start + (reading.end - reading.start) * ((p - reading.from) / (reading.to - reading.from));
      line.current.position.set(x - 0.21, ROAD + bob, DEPTH / 2 + 0.03);
      own.light.opacity = 0.32;
      const at = own.fan.getAttribute("position") as THREE.BufferAttribute;
      at.setXYZ(0, GATES[reading.gate]!, GATE_LAMP_Y, 0.25);
      at.setXYZ(1, x, ROAD + bob + HEIGHT / 2, DEPTH / 2 + 0.02);
      at.setXYZ(2, x, ROAD + bob - HEIGHT / 2, DEPTH / 2 + 0.02);
      at.needsUpdate = true;
    }

    gates.forEach(({ current: g }, i) => {
      const clear = CLEAR[i]!;
      g.looks = during(LOOKS[i]!, clear, p);
      g.refused = i === 0 ? refused : 0;
      g.clear = smoothstep(clear, clear + 0.004, p);
      g.open = still && i === 0 ? 1 : smoothstep(clear + 0.002, clear + (i === 0 ? 0.03 : 0.018), p);
      if (crossed(marks.current[i]!, p, clear + 0.01)) {
        burst(SPOT.set(X0 + GATES[i]! - 0.2, 0.2, 0.5), palette.stone, 6, { speed: 1.6, size: 0.08, gravity: 9, span: 1.4 });
      }
    });
    if (crossed(marks.current[3]!, p, 0.085)) burst(SPOT.set(X0 + A, ROAD, 0.3), palette.dangerGlow, 4, { speed: 2.4, size: 0.09, span: 0.6 });
    if (crossed(marks.current[4]!, p, 0.56)) burst(SPOT.set(X0 + GLOBE - 0.8, 2.4, 0.8), palette.signalGlow, 8, { speed: 2.6, size: 0.1, span: 0.8 });
  });

  return (
    <group>
      {GATES.map((dx, i) => (
        <Gate key={dx} x={X0 + dx} number={i + 1} state={gates[i]!} parts={parts} />
      ))}
      <group position-x={X0}>
        <group ref={packet}>
          {(
            [
              [HEAD, "EXAM", "right", HEAD / 2 - 0.02],
              [TAIL, "PLE.ORG", "left", -TAIL / 2 + 0.02],
            ] as const
          ).map(([w, name, side, x], i) => (
            <group key={name} ref={(g) => void (halves.current[i] = g)}>
              <RoundedBox args={[w, HEIGHT, DEPTH]} radius={0.035} smoothness={2} material={own.paper} />
              <Text font={FONT} fontSize={LETTERS} position={[x, 0, DEPTH / 2 + 0.01]} color={palette.night} anchorX={side} anchorY="middle">
                {name}
              </Text>
            </group>
          ))}
        </group>
        <group ref={decoy} visible={false} userData={{ noShadow: true }}>
          <mesh geometry={own.box} material={own.veil} />
          <lineSegments geometry={own.edges} material={own.outline} />
          <Text
            ref={(o: Label | null) => void (decoyLabel.current = o)}
            font={FONT}
            fontSize={LETTERS}
            position={[0, 0, DEPTH / 2 + 0.01]}
            color={palette.nightLight}
            anchorX="center"
            anchorY="middle"
          >
            FAKE
          </Text>
        </group>
        <mesh ref={line} material={own.line} visible={false} renderOrder={2} userData={{ noShadow: true }}>
          <planeGeometry args={[0.42, HEIGHT + 0.12]} />
        </mesh>
        {/* The light from the lamp to the line. Its corners move in each frame, so its bounds are not kept. */}
        <mesh ref={beam} geometry={own.fan} material={own.light} visible={false} frustumCulled={false} userData={{ noShadow: true }} />
      </group>
      <Globe x={X0 + GLOBE} />
    </group>
  );
}
