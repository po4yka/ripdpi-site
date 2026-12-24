import { Text } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import { CHAPTERS } from "~/story/chapters";
import { chapterShown } from "~/story/progress";
import { smoothstep, useChapter, usePalette } from "./kit";
import { backOff, shotAt } from "./shots";
import { FONT } from "./Tomb";

/** The captions stand in the landscape, behind the props, so the stone, the wall and the ghosts pass in front. */
const DEPTH = -4.5;
/** How far from the last camera its caption stands: behind the night ghost, before the first station. */
const FINALE_DEPTH = 26;
const LINE_HEIGHT = 0.92;
/** The foot of the page header and a gap, in CSS pixels: a caption starts under it. */
const HEADER = 84;

/** How many lines a caption takes at this width, in ems (a glyph of this face is about 0.56 em wide). */
function lineCount(caption: string, ems: number): number {
  let lines = 1;
  let run = 0;
  for (const word of caption.split(" ")) {
    const w = word.length * 0.56;
    if (run && run + 0.56 + w > ems) {
      lines++;
      run = w;
    } else run += (run ? 0.56 : 0) + w;
  }
  return lines;
}

export function Captions() {
  const palette = usePalette();
  // The lightest thing in the frame, kept just under the bloom threshold so the words do not glow.
  const color = useMemo(() => palette.nightLight.clone().multiplyScalar(1.25), [palette]);
  const chapter = useChapter();
  const size = useThree((s) => s.size);
  const fov = useThree((s) => (s.camera as THREE.PerspectiveCamera).fov);
  const texts = useRef<({ fillOpacity: number; position: THREE.Vector3; visible: boolean } | null)[]>([]);
  const aspect = size.width / size.height;
  // The captions start at the left edge of the page's own words. The push in of the camera spreads the frame by up to
  // a tenth, so they stand a little nearer to the middle than that edge.
  const start = useMemo(() => {
    const left = document.querySelector("[data-header] a")?.getBoundingClientRect().left ?? 0;
    return Math.min(0.43, (0.5 - left / size.width) / 1.08);
  }, [size.width]);
  const layout = CHAPTERS.map((ch, i) => {
    const shot = shotAt(i, aspect, size.height);
    const end = shot.lookZ !== undefined;
    const distance = end ? FINALE_DEPTH : shot.z * backOff(aspect) - DEPTH;
    const width = 2 * distance * Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect;
    const height = width / aspect;
    const maxWidth = width * (shot.captionWidth ?? 0.82);
    // A narrow caption shrinks until its longest word fits on one line (a glyph of this face is about 0.56 em wide).
    const longest = Math.max(...ch.caption.split(" ").map((w) => w.length));
    const widest = Math.min(height * 0.17, width * 0.12, maxWidth / (longest * 0.56));
    // On a short screen the header takes a large share: the lines shrink to end at the middle, above the props.
    const room = height * (0.5 - HEADER / size.height);
    const fontSize = Math.min(widest, room / (lineCount(ch.caption, maxWidth / widest) * LINE_HEIGHT));
    const block = lineCount(ch.caption, maxWidth / fontSize) * fontSize * LINE_HEIGHT;
    if (end) {
      // The last shot looks along the route, not across it: its caption stands square to that view, in its own frame.
      const view = new THREE.Object3D();
      view.position.set(shot.x, shot.y, shot.z);
      // An object turns its front to what it looks at, and a camera its back: the caption faces the camera.
      view.lookAt(shot.x * 2 - shot.lookX, shot.y * 2 - shot.lookY, shot.z * 2 - shot.lookZ!);
      const at = new THREE.Vector3(-width * start, Math.min(height * (shot.caption ?? 0.27), room - block / 2), -distance);
      view.updateMatrixWorld();
      at.applyMatrix4(view.matrixWorld);
      return { x: at.x, y: at.y, z: at.z, turn: view.quaternion.clone(), maxWidth, fontSize };
    }
    // The camera looks up, so behind the look point the middle of the frame stands higher than the look point.
    const far = backOff(aspect);
    const rise = shot.lookY - shot.y - (far - 1) * 0.8;
    const middle = shot.lookY + (far - 1) * 0.8 + (rise * -DEPTH) / (shot.z * far);
    const top = middle + room;
    const y = Math.min(shot.lookY + height * (shot.caption ?? 0.27), top - block / 2);
    return { x: shot.lookX - width * start, y, z: DEPTH, turn: undefined, maxWidth, fontSize };
  });

  useFrame(() => {
    const c = chapter.current;
    texts.current.forEach((t, i) => {
      if (!t) return;
      // The first caption gives way early to the carving it names.
      const a = i === 0 ? 1 - smoothstep(0.16, 0.28, c) : chapterShown(i, c);
      t.visible = a > 0.005;
      t.fillOpacity = a;
      // Rises a little as it comes in, and keeps rising as it goes. The last one stays, so it stands still.
      t.position.y = layout[i]!.y + (1 - smoothstep(-0.12, 0.1, c - i)) * -0.6 + (i < CHAPTERS.length - 1 ? smoothstep(0.5, 0.8, c - i) * 0.6 : 0);
    });
  });

  return (
    <group userData={{ noShadow: true }}>
      {CHAPTERS.map((ch, i) => {
        const { x, y, z, turn, maxWidth, fontSize } = layout[i]!;
        return (
          <Text
            key={ch.id}
            ref={(t: { fillOpacity: number; position: THREE.Vector3; visible: boolean } | null) => void (texts.current[i] = t)}
            font={FONT}
            fontSize={fontSize}
            maxWidth={maxWidth}
            lineHeight={LINE_HEIGHT}
            letterSpacing={-0.045}
            position={[x, y, z]}
            quaternion={turn}
            anchorX="left"
            anchorY="middle"
            color={color}
          >
            {ch.caption}
          </Text>
        );
      })}
    </group>
  );
}
