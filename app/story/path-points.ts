type Point = readonly [number, number];

/** The straight pieces that stand for one curve. */
const PIECES = 64;

/**
 * Points at equal distances along a path of `M`, `L`, `H`, `V`, `C` and `Z` commands, all absolute. The browser's own
 * `getPointAtLength` measures the path again for every point, which holds the page for 0.1 s at load.
 */
export function pathPoints(d: string, count: number): [number, number][] {
  const line: Point[] = [];
  let from: Point = [0, 0];
  const to = (p: Point) => void line.push((from = p));
  for (const [, command, values] of d.matchAll(/([A-Z])([^A-Z]*)/g)) {
    const n = (values!.match(/-?[\d.]+/g) ?? []).map(Number);
    if (command === "M" || command === "L") for (let i = 0; i < n.length; i += 2) to([n[i]!, n[i + 1]!]);
    else if (command === "H") to([n[0]!, from[1]]);
    else if (command === "V") to([from[0], n[0]!]);
    else if (command === "Z") to(line[0]!);
    else if (command === "C") {
      for (let i = 0; i < n.length; i += 6) {
        const [x0, y0] = from;
        for (let k = 1; k <= PIECES; k++) {
          const t = k / PIECES;
          const s = 1 - t;
          const [a, b, c, e] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
          to([a * x0 + b * n[i]! + c * n[i + 2]! + e * n[i + 4]!, a * y0 + b * n[i + 1]! + c * n[i + 3]! + e * n[i + 5]!]);
        }
      }
    } else throw new Error(`pathPoints: no support for the command ${command}`);
  }
  const run = [0];
  for (let i = 1; i < line.length; i++) run.push(run[i - 1]! + Math.hypot(line[i]![0] - line[i - 1]![0], line[i]![1] - line[i - 1]![1]));
  const length = run[run.length - 1]!;
  let i = 0;
  return Array.from({ length: count }, (_, k) => {
    const want = (length * k) / count;
    while (i < line.length - 2 && run[i + 1]! < want) i++;
    const [p, q] = [line[i]!, line[i + 1]!];
    const t = (want - run[i]!) / (run[i + 1]! - run[i]! || 1);
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  });
}
