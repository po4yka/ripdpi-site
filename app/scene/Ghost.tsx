import { useFrame } from "@react-three/fiber";
import { useMemo, useRef } from "react";
import * as THREE from "three";

import { opening } from "~/story/opening";
import { arc, pointer, radialTexture, smoothstep, toPointer, usePalette, useSceneTime } from "./kit";
import { EYES } from "./outline";
import { sheetGeometry } from "./sheet";
import { beam, BEAM_GLSL } from "./xray";

/** One halo for every ghost: the texture never changes, so thirteen copies would only fill memory. */
let ghostHalo: THREE.Texture | undefined;

const eyesAt = new THREE.Vector3();
const gaze = new THREE.Vector2();
/** The height of the eyes over the hem. */
const EYES_Y = EYES.y;
/** The sheet's own light, and the light it throws on the ground. */
const SHINE = 0.18;
const LAMP = 5;

/** A quarter turn, less the little that the last camera stands in front of the route. */
const FACE_BACK = 1.38;

const ghostKey = () => "ghost";
const scannedKey = () => "ghost-scanned";

/**
 * What a ghost adds to the standard material. The hem waves and trails behind the ghost, and the normals follow it,
 * so the moonlight on the hem stays right. A phased ghost shows only where the eye looks along its surface: an
 * outline, as the dashed ghost of the app. The eyes are drawn on the sheet itself, so they follow its curve. They are
 * dark on the sheet, and light on an outline, which has the dark sky behind it. A `scanned` ghost is the same outline
 * wherever the scanner's beam crosses it (see xray.tsx).
 */
function ghostShader(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: Record<string, THREE.IUniform>, scanned: boolean): void {
  Object.assign(shader.uniforms, uniforms, scanned && beam);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nuniform float uLag; uniform float uWave; uniform float uTurn; varying vec3 vSheet;")
    .replace(
      "#include <beginnormal_vertex>",
      `#include <beginnormal_vertex>
      float hemAt = uTurn + position.x * 4.2;
      float hem = max(0.0, 1.0 - position.y / 0.9);
      float hemSlope = position.y < 0.9 ? -1.0 / 0.9 : 0.0;
      mat3 hemMove = mat3(1.0, hem * uWave * 4.2 * cos(hemAt), 0.0, -uLag * 0.4 * hemSlope, 1.0 + hemSlope * uWave * sin(hemAt), 0.0, 0.0, 0.0, 1.0);
      objectNormal = normalize(transpose(inverse(hemMove)) * objectNormal);
      vSheet = position;`,
    )
    .replace(
      "#include <begin_vertex>",
      `#include <begin_vertex>
      transformed.x -= uLag * 0.4 * hem;
      transformed.y += hem * uWave * sin(hemAt);`,
    );
  if (scanned) {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vWorld;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;");
  }
  shader.fragmentShader = shader.fragmentShader
    .replace(
      "#include <common>",
      `#include <common>\nuniform float uPhase; uniform float uFade; uniform vec4 uEyes; uniform vec3 uEyeColor; varying vec3 vSheet;
      ${scanned ? `varying vec3 vWorld; uniform vec3 uCut; ${BEAM_GLSL}` : ""}`,
    )
    .replace(
      "#include <tonemapping_fragment>",
      `float phase = uPhase;
      ${scanned ? "float depth = inBeam(vWorld); float inside = smoothstep(-0.015, 0.015, depth); phase = max(phase, inside);" : ""}
      float rim = pow(max(0.0, 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)))), 1.5);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, diffuse, phase * 0.7);
      gl_FragColor.a *= mix(1.0, 0.05 + 0.95 * rim, phase);
      float eye = length((vec2(abs(vSheet.x - uEyes.x) - ${EYES.x}, vSheet.y - uEyes.y)) / max(uEyes.zw, 1e-3));
      float soft = fwidth(eye);
      float seen = vSheet.z > 0.0 ? 1.0 - smoothstep(1.0 - soft, 1.0 + soft, eye) : 0.0;
      gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uEyeColor, diffuse, phase), seen);
      gl_FragColor.a = mix(gl_FragColor.a, uFade * mix(1.0, ${scanned ? "mix(0.8, 0.3, inside)" : "0.8"}, phase), seen);
      ${scanned ? "float cut = beamCut(depth) * (1.0 - uPhase); gl_FragColor = mix(gl_FragColor, vec4(uCut, uFade), cut);" : ""}
      #include <tonemapping_fragment>`,
    );
}

export interface GhostState {
  position: THREE.Vector3;
  scale: number;
  /** Direction and share of speed, -1..1: the ghost leans into its motion and its hem trails. */
  lag: number;
  /** 0 is solid; 1 is a faint outline that passes through things. */
  phase: number;
  /** Where the eyes look, -1..1. */
  look: number;
  visible: boolean;
  still: boolean;
  /** 1 is there; 0 is gone. A ghost comes and goes by this, not by a cut. What it carries, its glow and its light do not fade. */
  fade: number;
  /** How open the eyes are: 1 open, about 0.45 narrow. */
  open: number;
}

/** A ghost's state, owned by the station that drives it and mutated in that station's useFrame. */
export function useGhostState(init: Partial<Omit<GhostState, "position">> & { position: [number, number, number] }) {
  return useRef<GhostState>({
    scale: 1,
    lag: 0,
    phase: 0,
    look: 0,
    visible: true,
    still: false,
    fade: 1,
    open: 1,
    ...init,
    position: new THREE.Vector3(...init.position),
  });
}

/**
 * The ghost: two tall eyes and a sheet with a wavy hem. It floats, leans into its motion and blinks. It does not
 * jump (SceneGhost.kt).
 */
export function Ghost({
  state,
  id = 0,
  glow = 0,
  light = false,
  small = false,
  scanned = false,
  children,
}: {
  /** What the ghost carries: it floats, leans and bobs with the ghost. In the ghost's own units, y up from the hem. */
  children?: React.ReactNode;
  state: { current: GhostState };
  id?: number;
  /** A signal-coloured glow behind the ghost, 0..1. */
  glow?: number;
  /** The ghost lights the ground around it. */
  light?: boolean;
  /** A ghost drawn small, as a packet: larger eyes, so they still read, and no aura to wash out what it rides. */
  small?: boolean;
  /** The beam of the wall's scanner looks into this ghost, and finds nothing. */
  scanned?: boolean;
}) {
  const palette = usePalette();
  const time = useSceneTime();
  const geometry = useMemo(() => sheetGeometry(), []);
  const uniforms = useMemo(
    () => ({
      uLag: { value: 0 },
      uWave: { value: 0 },
      uTurn: { value: 0 },
      uPhase: { value: 0 },
      uFade: { value: 1 },
      /** Where the eyes are on the sheet, and half their width and height. */
      uEyes: { value: new THREE.Vector4(0, EYES_Y, 0, 0) },
      uEyeColor: { value: palette.eye },
      uCut: { value: palette.dangerGlow },
    }),
    [palette],
  );
  const compile = useMemo(() => (shader: THREE.WebGLProgramParametersWithUniforms) => ghostShader(shader, uniforms, scanned), [uniforms, scanned]);
  const halo = (ghostHalo ??= radialTexture());
  const group = useRef<THREE.Group>(null!);
  const body = useRef<THREE.Group>(null!);
  const sheet = useRef<THREE.MeshStandardMaterial>(null!);
  const aura = useRef<THREE.MeshBasicMaterial>(null);
  const lamp = useRef<THREE.PointLight>(null);
  const lean = useRef(0);

  useFrame((frame, delta) => {
    const s = state.current;
    group.current.visible = s.visible && s.fade > 0.01;
    if (!group.current.visible) return;
    const t = time.current;
    // The lean follows the station's value over a moment, so a ghost that starts or stops does not snap.
    // A scene that draws only on scroll (reduced motion) has no frames to ease over: there the lean is set.
    const want = Math.max(-1, Math.min(1, s.lag));
    lean.current = frame.frameloop === "always" ? THREE.MathUtils.damp(lean.current, want, 5, delta) : want;
    const lag = lean.current;
    const speed = Math.abs(lag);

    group.current.position.copy(s.position);
    group.current.scale.setScalar(s.scale);
    // At the end every ghost turns with the camera, to the reader who looks back along the route.
    group.current.rotation.y = arc.finale * FACE_BACK;
    body.current.position.y = s.still ? 0 : Math.sin(t * 1.7 + id * 2.1) * 0.17;
    body.current.rotation.z = -lag * 0.14;
    body.current.scale.set(1 + speed * 0.05, 1 - speed * 0.05, 1);

    // The hem waves, faster when the ghost moves, and trails behind it (see `ghostShader`).
    uniforms.uLag.value = lag;
    uniforms.uWave.value = 0.07 + speed * 0.06;
    uniforms.uTurn.value = t * (3 + speed * 4) + id;

    // Phasing: the sheet empties to its outline, as the dashed ghost does in the app.
    uniforms.uPhase.value = s.phase;
    sheet.current.opacity = s.fade;
    // The beam may come over a scanned ghost in any frame, and a new shader in that frame would be a stutter.
    const clear = scanned || s.fade < 0.99 || s.phase > 0.01;
    if (sheet.current.transparent !== clear) {
      sheet.current.transparent = clear;
      // three.js compiles opacity out of an opaque material, so the shader must change with the flag.
      sheet.current.needsUpdate = true;
    }
    // Such a ghost is see-through only for the beam, so it keeps the shadow of a solid one.
    sheet.current.userData.casts = scanned && s.fade >= 0.99 && s.phase <= 0.01;
    // An outline passes through things: it shows over the wall or the stone it is in, eyes and all.
    const solid = s.phase < 0.5;
    sheet.current.depthWrite = solid;
    sheet.current.depthTest = solid;
    uniforms.uFade.value = s.fade;
    if (aura.current) aura.current.opacity = 0.1 * s.fade * (1 - s.phase * 0.7) * opening.light;
    sheet.current.emissiveIntensity = SHINE * opening.light;
    if (lamp.current) lamp.current.intensity = LAMP * opening.light;

    // Blink now and then; look toward the motion.
    const blink = (t * 0.19 + id * 0.37) % 1 > 0.965 ? 0.12 : s.open;
    // The eyes open out of nothing as the ghost comes, so they do not appear by a cut.
    const shown = Math.min(1, Math.max(0, (s.fade - 0.3) / 0.5));
    const eye = small ? 1.4 : 1;
    const e = uniforms.uEyes.value;
    e.z = EYES.w * shown * eye;
    e.w = 0.37 * blink * shown * eye;
    // The eyes go to the reader's pointer while it moves; at rest they look where the ghost goes.
    const follow = pointer.idle < 4;
    if (follow) toPointer(frame, body.current.localToWorld(eyesAt.set(0, EYES_Y, 0)), gaze).multiplyScalar(3).clampScalar(-1, 1);
    e.x = THREE.MathUtils.damp(e.x, (follow ? gaze.x : s.look || lag) * 0.09, 10, delta);
    e.y = THREE.MathUtils.damp(e.y, EYES_Y + (follow ? gaze.y * 0.07 : 0), 10, delta);
  });

  return (
    // Only the ghost of the night, which glows, stays for the last shot: the others would stand in the river.
    <group ref={group} userData={{ leaves: glow === 0 }}>
      <group ref={body}>
        {/* The ghost's own pale aura, and the signal glow of the night ghost. */}
        {!small && (
          <mesh position={[0, 1.4, -0.4]} scale={[5, 5, 1]} userData={{ noShadow: true }}>
            <planeGeometry />
            <meshBasicMaterial ref={aura} map={halo} color={palette.sheet} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
          </mesh>
        )}
        {glow > 0 && (
          <mesh position={[0, 1.4, -0.5]} scale={[5.5, 5.5, 1]} userData={{ noShadow: true }}>
            <planeGeometry />
            <meshBasicMaterial map={halo} color={palette.signal} transparent opacity={0.5 * glow} depthWrite={false} blending={THREE.AdditiveBlending} />
          </mesh>
        )}
        {/* Well in front of the sheet: a light close to the hem burns a white spot in it. */}
        {light && <pointLight ref={lamp} position={[0, 0.5, 2.4]} color={palette.sheet} intensity={LAMP} distance={8} decay={1.6} />}
        {/* A scanned ghost is drawn after the beam, so the light shows through its outline. */}
        <mesh geometry={geometry} renderOrder={scanned ? 1 : 0}>
          <meshStandardMaterial
            ref={sheet}
            color={palette.sheet}
            emissive={palette.sheet}
            emissiveIntensity={SHINE}
            roughness={0.85}
            // The beam may come over a scanned ghost in any frame, so it is see-through from the start, and still casts.
            transparent={scanned}
            userData-casts={scanned}
            // It turns see-through and back, which takes two programs (see warmup.ts).
            userData-fades={!scanned}
            onBeforeCompile={compile}
            // Every ghost compiles to the same program, and every scanned one to a second.
            customProgramCacheKey={scanned ? scannedKey : ghostKey}
          />
        </mesh>
        {children}
      </group>
    </group>
  );
}

let pool: { geometry: THREE.PlaneGeometry; texture: THREE.Texture } | undefined;

/** A dark that is full under a thing and thins out to nothing at its edge: an alpha map, so it is drawn in greys. */
function poolTexture(): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const g = canvas.getContext("2d")!;
  const fall = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  // The steps of a smooth fall: a straight one shows its end as an edge.
  for (let i = 0; i <= 16; i++) {
    const v = Math.round(255 * (1 - smoothstep(0.25, 1, i / 16)));
    fall.addColorStop(i / 16, `rgb(${v},${v},${v})`);
  }
  g.fillStyle = fall;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/** The soft shadow under a thing standing on the ground, `w` and `d` from its middle to where it ends. */
export function Shadow({ x, z = 0, w, d = 0.5, opacity = 0.6 }: { x: number; z?: number; w: number; d?: number; opacity?: number }) {
  const palette = usePalette();
  pool ??= { geometry: new THREE.PlaneGeometry(2, 2), texture: poolTexture() };
  return (
    // A little wider than the thing: the outer part of the fall is too thin to see.
    <mesh position={[x, 0.012, z]} rotation-x={-Math.PI / 2} scale={[w * 1.3, d * 1.6, 1]} geometry={pool.geometry} userData={{ noShadow: true }}>
      <meshBasicMaterial color={palette.night} alphaMap={pool.texture} transparent opacity={opacity} depthWrite={false} />
    </mesh>
  );
}
