import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { noiseTexture, smoothstep, usePalette, type Palette } from "./kit";
import { CAP_HEIGHT, LETTERS } from "./letters";
import { block, crackGeometry, growCrack } from "./shapes";

/** Weathered granite, shared by every stone: the noise takes a million sines to draw, so it is drawn once. */
let granite: THREE.CanvasTexture | undefined;
export function graniteGrain(): THREE.CanvasTexture {
  if (!granite) (granite = noiseTexture(256, 8, 5, 0.3)).repeat.set(0.6, 0.6);
  return granite;
}

export const TOMB_W = 5;
export const TOMB_H = 6.3;
const TOMB_D = 1.1;
const TOMB_BEVEL = 0.08;
/** The front of the stone: the face of the panel that carries the carving. */
export const TOMB_FRONT = TOMB_D / 2 + TOMB_BEVEL;
export const FONT = "/fonts/geist_sans_bold.ttf";

/** The panel stands out from the stone by this, and the carving goes almost through it. */
const PANEL = 0.13;
/** The plain border of the stone around the panel. */
const BORDER = 0.24;

// The crack of the app's tombstone (SceneGhost.kt, TombCrack and its branches), in units of the stone's w and h.
// The first point sits on the edge of the panel, so the line does not stand above the stone.
const CRACK = [0.1, -0.95, 0.02, -0.86, 0.14, -0.74, 0.04, -0.6, 0.2, -0.5, 0.12, -0.36];
const BRANCH_A = [0.14, -0.74, 0.3, -0.7, 0.36, -0.62];
const BRANCH_B = [0.04, -0.6, -0.1, -0.55, -0.16, -0.46];

function crackPoints(list: number[]): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < list.length; i += 2) out.push([list[i]! * TOMB_W, -list[i + 1]! * TOMB_H]);
  return out;
}

export interface TombState {
  carving: number;
  cracked: number;
  tilt: number;
  /** A sideways shake of the stone, in world units. */
  tremble?: number;
}

/** The arch of the stone, `inset` in from its edge. */
function arch(inset: number): THREE.Shape {
  const r = TOMB_W / 2;
  const s = new THREE.Shape();
  s.moveTo(-r + inset, inset);
  s.lineTo(-r + inset, TOMB_H - r);
  s.absarc(0, TOMB_H - r, r - inset, Math.PI, 0, true);
  s.lineTo(r - inset, inset);
  s.closePath();
  return s;
}

/** The letters of a word with its capitals centred on x = 0 and `y`: the edge of each letter, and the island in it. */
function word(text: string, size: number, y: number): { edge: THREE.Vector2[]; island?: THREE.Vector2[] }[] {
  const width = [...text].reduce((sum, ch) => sum + LETTERS[ch]!.advance, 0) * size;
  let x = -width / 2;
  return [...text].map((ch) => {
    const { advance, contours } = LETTERS[ch]!;
    const [edge, island] = contours.map((steps) => {
      const path = new THREE.Path();
      const at = (px: number, py: number) => [x + px * size, y + (py - CAP_HEIGHT / 2) * size] as const;
      for (const step of steps) {
        if (step[0] === "Q") path.quadraticCurveTo(...at(step[1], step[2]), ...at(step[3], step[4]));
        else if (step[0] === "M") path.moveTo(...at(step[1], step[2]));
        else path.lineTo(...at(step[1], step[2]));
      }
      return path.getPoints(6);
    });
    x += advance * size;
    return { edge: edge!, island };
  });
}

/** The stone in three parts: its body, the panel cut along the carving, and the plugs that fill the cuts. */
function tombShapes(palette: Palette) {
  const depth = TOMB_D - PANEL;
  const body = new THREE.ExtrudeGeometry(arch(0), {
    depth,
    bevelEnabled: true,
    bevelThickness: TOMB_BEVEL,
    bevelSize: TOMB_BEVEL,
    bevelSegments: 2,
    curveSegments: 32,
  }).translate(0, 0, -TOMB_D / 2);

  const carving = [...word("R.I.P.", TOMB_W * 0.15, TOMB_H * 0.68), ...word("DPI", TOMB_W * 0.3, TOMB_H * 0.44)];
  const ruleW = TOMB_W * 0.22;
  const ruleY = TOMB_H * 0.3;
  carving.push({ edge: [
      new THREE.Vector2(-ruleW, ruleY - 0.045),
      new THREE.Vector2(ruleW, ruleY - 0.045),
      new THREE.Vector2(ruleW, ruleY + 0.045),
      new THREE.Vector2(-ruleW, ruleY + 0.045),
    ] });

  const panel = arch(BORDER);
  panel.holes = carving.map(({ edge }) => new THREE.Path(edge));
  const islands = carving.flatMap(({ island }) => (island ? [new THREE.Shape(island)] : []));
  const bevel = 0.025;
  const front = new THREE.ExtrudeGeometry([panel, ...islands], {
    depth: PANEL - bevel,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 32,
  }).translate(0, 0, TOMB_FRONT - PANEL);

  const plugs = new THREE.ExtrudeGeometry(
    carving.map(({ edge, island }) => {
      const s = new THREE.Shape(edge);
      if (island) s.holes = [new THREE.Path(island)];
      return s;
    }),
    { depth: PANEL, bevelEnabled: false },
  ).translate(0, 0, TOMB_FRONT - PANEL);

  const lip = palette.stone.clone().lerp(palette.paper, 0.35);
  const cracks = [CRACK, BRANCH_A, BRANCH_B].map((list, i) => crackGeometry(crackPoints(list), i ? 0.07 : 0.13, palette.night, lip));
  const base = block(TOMB_W * 1.18, 0.75, TOMB_D * 1.5, 0, 0.125, 0, 0.06);
  // The grain of the base runs at the scale of the stone's own.
  const uv = base.getAttribute("uv");
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * TOMB_W, uv.getY(i));
  return { body, front, plugs, base, cracks };
}

/** The tombstone of the app icon: an arch on a base, carved R.I.P. DPI, with a crack that grows. */
export function Tomb({ state, x = 0, z = 0 }: { state: { current: TombState }; x?: number; z?: number }) {
  const palette = usePalette();
  const shapes = useMemo(() => tombShapes(palette), [palette]);
  const grain = graniteGrain();
  // Weathered granite: grain in the colour and in the surface.
  const [rock, cut] = useMemo(
    () => [0, 1].map(() => new THREE.MeshStandardMaterial({ color: palette.stone, map: grain, bumpMap: grain, bumpScale: 4, roughness: 0.92 })) as [
      THREE.MeshStandardMaterial,
      THREE.MeshStandardMaterial,
    ],
    [palette, grain],
  );
  useEffect(
    () => () => {
      const { cracks, ...rest } = shapes;
      [...Object.values(rest), ...cracks].forEach((g) => g.dispose());
    },
    [shapes],
  );
  useEffect(() => () => (rock.dispose(), cut.dispose()), [rock, cut]);
  const stone = useRef<THREE.Group>(null!);
  const plugs = useRef<THREE.Mesh>(null!);
  const cracks = useRef<(THREE.Mesh | null)[]>([]);

  useFrame(() => {
    const s = state.current;
    stone.current.rotation.z = s.tilt;
    stone.current.position.x = s.tremble ?? 0;
    // The letters sink into the stone and darken as they go: before that they are flush with it, and nothing shows.
    plugs.current.position.z = -(PANEL - 0.01) * s.carving;
    cut.color.copy(palette.stone).lerp(palette.night, 0.85 * s.carving);
    // The crack grows from the top, then its branches, as the app does.
    [s.cracked, smoothstep(0.45, 0.8, s.cracked), smoothstep(0.65, 1, s.cracked)].forEach((k, i) => growCrack(cracks.current[i]!, k));
  });

  return (
    <group position={[x, 0, z]}>
      {/* The base stays flat on the ground: only the stone leans in it. */}
      <mesh geometry={shapes.base} material={rock} />
      <group ref={stone}>
        <mesh geometry={shapes.body} material={rock} />
        <mesh geometry={shapes.front} material={rock} />
        <mesh ref={plugs} geometry={shapes.plugs} material={cut} />
        {shapes.cracks.map((g, i) => (
          <mesh key={i} ref={(m) => void (cracks.current[i] = m)} geometry={g} position-z={TOMB_FRONT + 0.004} userData={{ noCast: true }}>
            <meshStandardMaterial vertexColors roughness={0.95} />
          </mesh>
        ))}
      </group>
    </group>
  );
}
