import * as THREE from "three";

import { SHEET, SHEET_HEM } from "~/story/ghost";

/** The step of the grid that the sheet is cut on, in the ghost's units. A ghost drawn small needs fewer. */
const FINE = 0.065;
/** The sheet stands this far outside its outline, so the thin tips of the hem have some body. */
const OUTSET = 0.05;
/** Half the thickness of the body, and the distance from the edge at which the sheet reaches it. */
const THICK = 0.62;
const ROUND = 0.85;

/** The outline of the ghost (`SHEET`), in its design units divided by 10. Here y grows up and the hem sits at y = 0. */
function outline(): THREE.Vector2[] {
  const s = new THREE.Shape();
  for (const [command, ...n] of SHEET) {
    const p = n.map((v, i) => (i % 2 ? -(v - SHEET_HEM) : v) / 10) as [number, number, number, number, number, number];
    if (command === "M") s.moveTo(p[0], p[1]);
    else if (command === "Q") s.quadraticCurveTo(p[0], p[1], p[2], p[3]);
    else s.bezierCurveTo(...p);
  }
  return s.getSpacedPoints(480);
}

/**
 * How deep a point lies inside the outline: 0 on the edge, below 0 outside. Near the edge it is the plain distance.
 * Further in it is a smooth mean over the whole edge, because the plain distance has a crease along the middle of a
 * body, and the light would show it as a fold.
 */
function depthIn(points: THREE.Vector2[], x: number, y: number): number {
  let nearest = Infinity;
  let inside = false;
  let sum = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length2 = dx * dx + dy * dy;
    if (length2 === 0) continue;
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (y - a.y) * dy) / length2));
    nearest = Math.min(nearest, (a.x + t * dx - x) ** 2 + (a.y + t * dy - y) ** 2);
    if (a.y > y !== b.y > y && x < (dx * (y - a.y)) / dy + a.x) inside = !inside;
    sum += Math.sqrt(length2) / (((a.x + b.x) / 2 - x) ** 2 + ((a.y + b.y) / 2 - y) ** 2) ** 2;
  }
  const plain = Math.sqrt(nearest) * (inside ? 1 : -1);
  if (plain < 0.05) return plain + OUTSET;
  // For a straight edge at the distance d the sum is pi / (2 d^3), so this gives d back.
  const mean = Math.cbrt(Math.PI / (2 * sum));
  return THREE.MathUtils.lerp(plain, mean, THREE.MathUtils.smoothstep(plain, 0.05, 0.14)) + OUTSET;
}

const sheets = new Map<number, THREE.BufferGeometry>();

/**
 * The sheet of the ghost as a body: the outline of the app icon from the front, round like a pillow from the side.
 * One geometry for every ghost of a size: the shader moves its hem, so no ghost needs vertices of its own.
 */
export function sheetGeometry(CELL = FINE): THREE.BufferGeometry {
  const made = sheets.get(CELL);
  if (made) return made;
  const points = outline();
  const box = new THREE.Box2().setFromPoints(points).expandByScalar(OUTSET + CELL);
  const columns = Math.ceil((box.max.x - box.min.x) / CELL) + 1;
  const rows = Math.ceil((box.max.y - box.min.y) / CELL) + 1;
  const px = (i: number) => box.min.x + i * CELL;
  const py = (j: number) => box.min.y + j * CELL;
  const depth = Array.from({ length: columns * rows }, (_, n) => depthIn(points, px(n % columns), py(Math.floor(n / columns))));

  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const add = (x: number, y: number, z: number, n: THREE.Vector3) => {
    position.push(x, y, z);
    normal.push(n.x, n.y, n.z);
    return position.length / 3 - 1;
  };
  const n = new THREE.Vector3();
  /** The slope of the sheet at a point: which way its normal leans, and how much of it still faces the viewer. */
  const lean = (x: number, y: number, d: number) => {
    const e = 0.02;
    const u = Math.min(1, Math.max(0, d / ROUND));
    const k = (-THICK * 2 * (1 - u)) / ROUND / (2 * e);
    return n.set((depthIn(points, x + e, y) - depthIn(points, x - e, y)) * k, (depthIn(points, x, y + e) - depthIn(points, x, y - e)) * k, 2 * Math.sqrt(u * (2 - u)));
  };
  // Each place of the grid inside the outline has a vertex on the front and one on the back; the edge has one for both.
  const inner = new Map<number, [number, number]>();
  const nodeAt = (i: number, j: number): [number, number] => {
    const key = j * columns + i;
    let v = inner.get(key);
    if (!v) {
      const d = depth[key]!;
      const u = Math.min(1, d / ROUND);
      const z = THICK * Math.sqrt(u * (2 - u));
      lean(px(i), py(j), d).normalize();
      const front = add(px(i), py(j), z, n);
      n.z = -n.z;
      inner.set(key, (v = [front, add(px(i), py(j), -z, n)]));
    }
    return v;
  };
  const edge = new Map<string, [number, number]>();
  const edgeAt = (a: number, b: number): [number, number] => {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    let v = edge.get(key);
    if (!v) {
      const t = depth[a]! / (depth[a]! - depth[b]!);
      const x = THREE.MathUtils.lerp(px(a % columns), px(b % columns), t);
      const y = THREE.MathUtils.lerp(py(Math.floor(a / columns)), py(Math.floor(b / columns)), t);
      lean(x, y, 0).normalize();
      const at = add(x, y, 0, n);
      edge.set(key, (v = [at, at]));
    }
    return v;
  };
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < columns - 1; i++) {
      const corners = [
        [i, j],
        [i + 1, j],
        [i + 1, j + 1],
        [i, j + 1],
      ] as const;
      const ring: [number, number][] = [];
      corners.forEach(([ci, cj], k) => {
        const [ni, nj] = corners[(k + 1) % 4]!;
        const a = cj * columns + ci;
        const b = nj * columns + ni;
        if (depth[a]! > 0) ring.push(nodeAt(ci, cj));
        if (depth[a]! > 0 !== depth[b]! > 0) ring.push(edgeAt(a, b));
      });
      for (let k = 2; k < ring.length; k++) {
        index.push(ring[0]![0], ring[k - 1]![0], ring[k]![0]);
        index.push(ring[0]![1], ring[k]![1], ring[k - 1]![1]);
      }
    }
  }
  const sheet = new THREE.BufferGeometry();
  sheets.set(CELL, sheet);
  sheet.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  sheet.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  sheet.setIndex(index);
  return sheet;
}
