import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { hash } from "./kit";

/** Merges parts into one geometry and frees them: one draw for a prop of many pieces. */
export function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // Boxes and tubes have an index, extruded and rounded shapes have none, and only like merges with like.
  const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
  // So do the attributes: what one part does not have, the others lose.
  for (const p of flat) for (const name of Object.keys(p.attributes)) if (flat.some((other) => !other.hasAttribute(name))) p.deleteAttribute(name);
  const out = mergeGeometries(flat);
  if (!out) throw new Error("Parts that do not merge");
  new Set([...parts, ...flat]).forEach((p) => p.dispose());
  return out;
}

/** Gives every vertex of a part one tone, a share of its material's colour. */
export function toned(part: THREE.BufferGeometry, tone: number): THREE.BufferGeometry {
  const n = part.getAttribute("position").count;
  part.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).fill(tone), 3));
  return part;
}

/** A block of stone, brick or wood with its edges worn. */
export function block(w: number, h: number, d: number, x: number, y: number, z: number, radius = 0.03): THREE.BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, 1, radius).translate(x, y, z);
}

/** A rod from one point to another. */
export function rod(from: THREE.Vector3, to: THREE.Vector3, r: number, sides = 6): THREE.BufferGeometry {
  const along = to.clone().sub(from);
  const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize());
  const at = from.clone().add(to).multiplyScalar(0.5);
  return new THREE.CylinderGeometry(r, r, along.length(), sides).applyQuaternion(turn).translate(at.x, at.y, at.z);
}

/** A round line through points: a cable, a wire. */
export function cord(points: THREE.Vector3[], r: number, steps = points.length * 3, sides = 6): THREE.BufferGeometry {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), steps, r, sides);
}

/** A cut through a body across x: its place, its half height and its half width. */
export type Section = [x: number, y: number, halfHeight: number, halfWidth: number];

/** A smooth body through a row of oval cuts, from low x to high x: a bird, not a set of balls. */
export function loft(sections: Section[], sides = 16, steps = 4): THREE.BufferGeometry {
  const curve = (pick: (s: Section) => number) => new THREE.SplineCurve(sections.map((s, i) => new THREE.Vector2(i, pick(s))));
  const curves = [0, 1, 2, 3].map((k) => curve((s) => s[k]!));
  const rows = (sections.length - 1) * steps;
  const position: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const [x, y, h, w] = curves.map((c) => c.getPoint(i / rows).y) as Section;
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      position.push(x, y + Math.max(0, h) * Math.cos(a), Math.max(0, w) * Math.sin(a));
      if (i === rows) continue;
      const next = (k + 1) % sides;
      const [p, q, r, s] = [i * sides + k, i * sides + next, (i + 1) * sides + k, (i + 1) * sides + next];
      index.push(p, q, r, q, s, r);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** The indices of one step of a crack: two triangles of its dark and two of its lip. */
const STEP = 12;

/**
 * A crack on a face that looks along +z: a dark split, wide at its start and thin at its end, with a lit lip on the
 * side that faces the light, so it reads as cut in and not drawn on. `growCrack` opens it from its start.
 */
export function crackGeometry(points: [number, number][], width: number, core: THREE.Color, lip: THREE.Color): THREE.BufferGeometry {
  const path: THREE.Vector2[] = [];
  points.forEach(([x, y], i) => {
    const to = new THREE.Vector2(x, y);
    const from = path[path.length - 1];
    if (!from) return void path.push(to);
    const pieces = Math.max(2, Math.round(from.distanceTo(to) / (width * 2.2)));
    const start = from.clone();
    const side = new THREE.Vector2(-(to.y - start.y), to.x - start.x).normalize();
    for (let k = 1; k <= pieces; k++) {
      const p = start.clone().lerp(to, k / pieces);
      // The stone does not break along a ruler.
      if (k < pieces) p.addScaledVector(side, (hash(i * 31 + k * 7 + x * 13) - 0.5) * width * 1.4);
      path.push(p);
    }
  });
  const steps = path.length - 1;
  // The fill light comes from the left and above, so it is the right and lower wall that it reaches. One side for the
  // whole crack: a side that is chosen at each step turns the strip over where the crack changes its direction.
  const along = path[steps]!.clone().sub(path[0]!);
  const lit = -along.y - along.x < 0 ? -1 : 1;
  const position: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  path.forEach((p, i) => {
    const a = path[Math.max(0, i - 1)]!;
    const b = path[Math.min(steps, i + 1)]!;
    const side = new THREE.Vector2(-(b.y - a.y), b.x - a.x).normalize().multiplyScalar(lit);
    // It opens from a point, is widest near its start, and thins out to its end.
    const half = (width / 2) * Math.min(1, 0.12 + i * 0.44) * (1 - 0.8 * (i / steps)) * (0.75 + 0.5 * hash(i * 17 + points[0]![0] * 5));
    for (const [at, c] of [
      [-half, core],
      [half, core],
      [half, lip],
      [half + width * 0.22 * (1 - 0.6 * (i / steps)), lip],
    ] as const) {
      position.push(p.x + side.x * at, p.y + side.y * at, 0);
      color.push(c.r, c.g, c.b);
    }
    if (i === steps) return;
    const v = i * 4;
    for (const k of [v, v + 2]) {
      // Both windings face the viewer: which one that is depends on the side.
      if (lit < 0) index.push(k, k + 1, k + 4, k + 1, k + 5, k + 4);
      else index.push(k, k + 4, k + 1, k + 1, k + 4, k + 5);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  return g;
}

/** Shows the first share `k` of a crack. */
export function growCrack(mesh: THREE.Mesh | null, k: number): void {
  if (!mesh) return;
  const total = mesh.geometry.index!.count;
  mesh.visible = k > 0.01;
  mesh.geometry.setDrawRange(0, Math.ceil((total / STEP) * Math.min(1, k)) * STEP);
}

/**
 * A normal map from a drawing of heights, white high and black low. It repeats, so its edges must meet.
 */
export function normalMap(heights: HTMLCanvasElement, strength: number): THREE.CanvasTexture {
  const { width: w, height: h } = heights;
  const from = heights.getContext("2d")!.getImageData(0, 0, w, h).data;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d")!;
  const img = g.createImageData(w, h);
  const data = img.data;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const above = ((y + h - 1) % h) * w;
    const below = ((y + 1) % h) * w;
    for (let x = 0; x < w; x++) {
      const dx = (from[(row + (x === 0 ? w - 1 : x - 1)) * 4]! / 255 - from[(row + (x === w - 1 ? 0 : x + 1)) * 4]! / 255) * strength;
      const dy = (from[(below + x) * 4]! / 255 - from[(above + x) * 4]! / 255) * strength;
      // Not Math.hypot: it is many times slower, and these numbers need no guard against overflow.
      const l = Math.sqrt(dx * dx + dy * dy + 1);
      const k = (row + x) * 4;
      data[k] = 127.5 + (127.5 * dx) / l;
      data[k + 1] = 127.5 + (127.5 * dy) / l;
      data[k + 2] = 127.5 + 127.5 / l;
      data[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
