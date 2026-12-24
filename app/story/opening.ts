/**
 * The lights of the opening, 0 to 1, shared between the page (writer, with GSAP) and the scene (reader, in useFrame).
 * All are on unless the opening plays, so a scene that opens another way is lit from its first frame.
 */
export const opening = {
  /** The moon in the sky. */
  moon: 1,
  /** What the moon lights: the ground, the props, the haze and the ghost. */
  light: 1,
  /** How open the eyes of the first ghost are. */
  eyes: 1,
  /** The first caption, which takes the place of the page's own title. */
  words: 1,
  /** The camera's answer to the pointer, and its breath: it holds still while the drawn lines stand on the stone. */
  drift: 1,
};

export const DARK: typeof opening = { moon: 0, light: 0, eyes: 0, words: 0, drift: 0 };
export const LIT: typeof opening = { moon: 1, light: 1, eyes: 1, words: 1, drift: 1 };

/**
 * Where the first caption of the scene stands on screen: a map from its plane to the frame. The three columns are the
 * top left corner of the text, one em to the right and one em down, each as x, y and w in CSS pixels before the
 * division by w.
 */
export type TitlePlace = readonly [origin: Vec, right: Vec, down: Vec];
type Vec = readonly [x: number, y: number, w: number];

/** The CSS transform that puts text of `size` pixels, laid out with its corner at `left`, `top`, on that plane. */
export function titleMatrix([origin, right, down]: TitlePlace, left: number, top: number, size: number): number[] {
  const column = ([x, y, w]: Vec, scale: number) => [x - left * w, y - top * w, w].map((v) => (v * scale) / origin[2]);
  return [...column(right, 1 / size), ...column(down, 1 / size), ...column(origin, 1)];
}

/** The transform `share` of the way from the layout to `matrix`. */
export function titleTransform(matrix: number[], share: number): string {
  const [a, b, c, d, e, f, g, h, i] = matrix.map((v, k) => (k % 4 ? 0 : 1) * (1 - share) + v * share);
  return `matrix3d(${[a, b, 0, c, d, e, 0, f, 0, 0, 1, 0, g, h, 0, i].map((v) => Number(v!.toFixed(7))).join(",")})`;
}
