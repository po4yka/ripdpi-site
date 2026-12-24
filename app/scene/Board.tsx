import { RoundedBox } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { hash, since, useMaterials, usePalette, useSceneTime } from "./kit";

/** Every letter that the flaps can show. */
const LETTERS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ.#%&*@!?$";
const COLUMNS = 8;
const ROWS = Math.ceil(LETTERS.length / COLUMNS);
/** One letter of the atlas, in pixels: the shape of a cell of the board. */
const [GLYPH_W, GLYPH_H] = [128, 216];
/** The cells of the board, their step along it, and the size of one. */
const CELLS = 11;
const PITCH = 0.56;
const CELL_W = 0.5;
const CELL_H = 0.86;
/** The seconds that one flap takes to fall. */
const FALL = 0.075;

/** The letters in the page's own face, white on black: the board mixes its two colours by them. */
function useAtlas(): THREE.CanvasTexture {
  const atlas = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = GLYPH_W * COLUMNS;
    canvas.height = GLYPH_H * ROWS;
    const t = new THREE.CanvasTexture(canvas);
    t.anisotropy = 8;
    return t;
  }, []);
  useEffect(() => {
    let gone = false;
    const draw = () => {
      if (gone) return;
      const canvas = atlas.image as HTMLCanvasElement;
      const g = canvas.getContext("2d")!;
      g.fillStyle = "#000";
      g.fillRect(0, 0, canvas.width, canvas.height);
      g.fillStyle = "#fff";
      g.font = '700 156px "Geist Variable", sans-serif';
      g.textAlign = "center";
      g.textBaseline = "alphabetic";
      [...LETTERS].forEach((letter, i) => {
        // Wide letters are narrowed to their cell, as on a real board.
        g.fillText(letter, ((i % COLUMNS) + 0.5) * GLYPH_W, (Math.floor(i / COLUMNS) + 0.5) * GLYPH_H + 55, GLYPH_W * 0.86);
      });
      atlas.needsUpdate = true;
    };
    draw();
    // The face may still be on its way: the board is drawn again when it is there.
    void document.fonts.load('700 156px "Geist Variable"', LETTERS).then(draw, () => {});
    return () => void (gone = true);
  }, [atlas]);
  useEffect(() => () => atlas.dispose(), [atlas]);
  return atlas;
}

const matrix = new THREE.Matrix4();
const lift = new THREE.Matrix4();
const glyph = (letter: string) => Math.max(0, LETTERS.indexOf(letter));

/**
 * A split-flap board (CheckpointScene.kt, board). Each letter is two halves. When the text changes, the flaps of each
 * cell fall one after the other through a few chance letters to the new one, and the cells follow each other from the
 * left. `text` is read in every frame.
 */
export function Board({ position, text }: { position: [number, number, number]; text: { current: string } }) {
  const palette = usePalette();
  const { ink } = useMaterials();
  const time = useSceneTime();
  const atlas = useAtlas();
  const flaps = useRef<THREE.InstancedMesh>(null!);
  // The text on the way out, the one on the way in, and the time of the change.
  const change = useRef({ from: "", to: "", at: -Infinity });
  // For each half: the letter, which half of it, and its light.
  const geometry = useMemo(() => {
    const g = new THREE.PlaneGeometry(CELL_W, CELL_H / 2);
    g.setAttribute("aFlap", new THREE.InstancedBufferAttribute(new Float32Array(CELLS * 3 * 3), 3));
    return g;
  }, []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { atlas: { value: atlas }, letter: { value: palette.paper }, card: { value: palette.carve.clone().multiplyScalar(0.4) } },
        vertexShader: `
          attribute vec3 aFlap; varying vec2 vAt; varying vec2 vCard; varying float vLight;
          void main() {
            vec2 cell = vec2(mod(aFlap.x, ${COLUMNS}.0), floor(aFlap.x / ${COLUMNS}.0));
            vCard = uv;
            vAt = vec2((cell.x + uv.x) / ${COLUMNS}.0, 1.0 - (cell.y + 1.0 - (uv.y + 1.0 - aFlap.y) * 0.5) / ${ROWS}.0);
            vLight = aFlap.z;
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: `
          uniform sampler2D atlas; uniform vec3 letter; uniform vec3 card; varying vec2 vAt; varying vec2 vCard; varying float vLight;
          void main() {
            vec3 c = mix(card * (0.75 + 0.5 * vCard.y), letter, texture2D(atlas, vAt).r);
            gl_FragColor = vec4(c * vLight, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    [atlas, palette],
  );
  useEffect(() => () => (geometry.dispose(), material.dispose()), [geometry, material]);

  useFrame((frame) => {
    const c = change.current;
    const now = time.current;
    // The first text is simply there. So is every text of a scene that stands still: nothing would turn its flaps.
    const still = !c.to || frame.frameloop !== "always";
    if (text.current !== c.to) change.current = { from: c.to, to: text.current, at: now };
    if (still) change.current.at = -Infinity;
    const { from, to, at } = change.current;
    const attribute = geometry.getAttribute("aFlap") as THREE.InstancedBufferAttribute;
    for (let i = 0; i < CELLS; i++) {
      const stops = 4 + (i % 4);
      const run = Math.max(0, (since(now, at) - i * 0.06) / FALL);
      const step = Math.min(stops, Math.floor(run));
      const turn = step >= stops ? 1 : run - step;
      // The letter a cell shows after `k` falls: the old one, a few by chance, the new one.
      const letterAt = (k: number) =>
        k >= stops ? glyph(to[i] ?? " ") : k <= 0 ? glyph(from[i] ?? " ") : 1 + Math.floor(hash(i * 7.3 + k * 3.1 + to.charCodeAt(0)) * (LETTERS.length - 1));
      const old = letterAt(step);
      const next = letterAt(step + 1);
      const x = (i - (CELLS - 1) / 2) * PITCH;
      const set = (n: number, letter: number, half: 0 | 1, angle: number, light: number, z: number) => {
        attribute.setXYZ(n, letter, half, light);
        matrix.makeRotationX(angle).setPosition(x, 0, z);
        flaps.current.setMatrixAt(n, matrix.multiply(lift.makeTranslation(0, (half ? -1 : 1) * (CELL_H / 4 + 0.006), 0)));
      };
      // The new top is behind the falling flap, the old bottom in front of which it lands; the flap has both on it.
      set(i * 3, next, 0, 0, turn < 1 ? 0.55 + 0.45 * turn : 1, 0);
      set(i * 3 + 1, turn < 1 ? old : next, 1, 0, turn < 1 ? 1 - 0.35 * turn : 1, 0);
      const a = turn * Math.PI;
      if (turn >= 1) set(i * 3 + 2, next, 1, 0, 1, 0.004);
      else if (turn < 0.5) set(i * 3 + 2, old, 0, a, 0.45 + 0.55 * Math.cos(a), 0.004);
      else set(i * 3 + 2, next, 1, a - Math.PI, 0.45 - 0.55 * Math.cos(a), 0.004);
    }
    attribute.needsUpdate = true;
    flaps.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <group position={position}>
      <RoundedBox args={[CELLS * PITCH + 0.34, CELL_H + 0.5, 0.34]} radius={0.1} smoothness={3} material={ink} />
      <instancedMesh ref={flaps} args={[geometry, material, CELLS * 3]} position-z={0.19} frustumCulled={false} userData={{ noShadow: true }} />
    </group>
  );
}
