import { Text } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import { CHAPTERS } from "~/story/chapters";
import { opening } from "~/story/opening";
import { chapterShown } from "~/story/progress";
import { DEPTH, FIRST_PUSHES, layoutCaption, LETTER_SPACING, LINE_HEIGHT, PUSHES } from "./captionLayout";
import { smoothstep, useChapter, usePalette } from "./kit";
import { MOON_EDGE } from "./Scenery";
import { dolly, shotAt } from "./shots";
import { FONT } from "./Tomb";

/** What the page needs from the first caption: its mesh, and its layout in the plane of the text. */
export interface TitleText extends THREE.Object3D {
  textRenderInfo: { blockBounds: [left: number, bottom: number, right: number, top: number] };
  fontSize: number;
}

/** `onTitle` gets the first caption each time its letters are ready to draw. */
export function Captions({ onTitle }: { onTitle: (title: TitleText) => void }) {
  const palette = usePalette();
  // The lightest thing in the frame, kept just under the bloom threshold so the words do not glow.
  const color = useMemo(() => palette.nightLight.clone().multiplyScalar(1.25), [palette]);
  const chapter = useChapter();
  const size = useThree((s) => s.size);
  const fov = useThree((s) => (s.camera as THREE.PerspectiveCamera).fov);
  const texts = useRef<({ fillOpacity: number; position: THREE.Vector3; visible: boolean } | null)[]>([]);
  const aspect = size.width / size.height;
  const layout = useMemo(() => {
    // The captions start at the left edge of the page's own words.
    const left = document.querySelector("[data-header] a")?.getBoundingClientRect().left ?? 0;
    // On a portrait screen the moon stands over the captions, not beside them.
    const moon = aspect > 1 ? MOON_EDGE : undefined;
    return CHAPTERS.map((ch, i) =>
      layoutCaption(ch.caption, shotAt(i, aspect), { ...size, fov, left, moon }, i ? PUSHES : FIRST_PUSHES),
    );
  }, [size, aspect, fov]);

  useFrame(() => {
    const c = chapter.current;
    texts.current.forEach((t, i) => {
      if (!t) return;
      // The first caption gives way early to the carving it names.
      const a = i === 0 ? (1 - smoothstep(0.16, 0.28, c)) * opening.words : chapterShown(i, c);
      t.visible = a > 0.005;
      t.fillOpacity = a;
      // The words keep their place in the frame while the camera follows the action.
      t.position.x = layout[i]!.x + dolly.x;
      // Rises a little as it comes in, and rises on as it fades. The last one stays, so it stays in its place too:
      // a caption may stand right under the header.
      const leave = i === CHAPTERS.length - 1 ? 0 : smoothstep(0.6, 0.8, c - i);
      t.position.y = layout[i]!.y + (1 - smoothstep(-0.12, 0.1, c - i)) * -0.6 + leave * 0.6;
    });
  });

  return (
    <group userData={{ noShadow: true }}>
      {CHAPTERS.map((ch, i) => {
        const { text, x, y, fontSize } = layout[i]!;
        return (
          <Text
            key={ch.id}
            ref={(t: { fillOpacity: number; position: THREE.Vector3; visible: boolean } | null) => void (texts.current[i] = t)}
            font={FONT}
            fontSize={fontSize}
            lineHeight={LINE_HEIGHT}
            letterSpacing={LETTER_SPACING}
            position={[x, y, DEPTH]}
            anchorX="left"
            anchorY="middle"
            color={color}
            onSync={i === 0 ? onTitle : undefined}
          >
            {text}
          </Text>
        );
      })}
    </group>
  );
}
