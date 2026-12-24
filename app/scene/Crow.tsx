import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { moonRim, usePalette } from "./kit";
import { loft, merged, rod } from "./shapes";

export interface CrowState {
  position: THREE.Vector3;
  /** 0 on the stone; above 0 the wings beat. */
  flying: number;
  head: number;
  visible: boolean;
}

/** From the tail to the neck: a deep chest, a back that falls to a long flat tail. */
function bodyShape(): THREE.BufferGeometry {
  return merged([
    loft([
      [-1.72, -0.3, 0.01, 0.2],
      [-1.62, -0.28, 0.035, 0.27],
      [-1.2, -0.19, 0.055, 0.2],
      [-0.86, -0.1, 0.13, 0.17],
      [-0.5, -0.02, 0.28, 0.29],
      [-0.08, 0, 0.4, 0.38],
      [0.3, 0.1, 0.4, 0.35],
      [0.56, 0.3, 0.29, 0.26],
      [0.72, 0.46, 0.17, 0.17],
      [0.8, 0.52, 0.01, 0.01],
    ]),
    // The legs, and three toes on the stone from each.
    ...[0.13, -0.13].flatMap((z) => {
      const foot = new THREE.Vector3(0.12, -0.72, z);
      return [
        rod(new THREE.Vector3(0.02, -0.3, z), foot, 0.028, 5),
        ...[-0.05, 0.05, 0].map((dz, i) => rod(foot, new THREE.Vector3(i === 2 ? -0.06 : 0.3, -0.73, z + dz * 2), 0.02, 4)),
      ];
    }),
  ]);
}

/** The head from the nape to the tip of the beak, about the point where the neck turns. */
function headShape(): THREE.BufferGeometry {
  return loft([
    [-0.32, -0.14, 0.02, 0.02],
    [-0.22, -0.06, 0.2, 0.17],
    [-0.02, 0.03, 0.275, 0.235],
    [0.18, 0.03, 0.215, 0.185],
    [0.3, -0.01, 0.115, 0.095],
    [0.5, -0.03, 0.088, 0.055],
    [0.66, -0.07, 0.045, 0.03],
    [0.74, -0.11, 0.004, 0.004],
  ]);
}

/** A wing, flat, from its root at the origin to its tip along +y, with the long feathers apart at its end. */
function wingShape(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.45, 0);
  s.lineTo(0.42, 0);
  s.quadraticCurveTo(0.62, 0.62, 0.34, 1.2);
  s.quadraticCurveTo(0.26, 1.52, 0.06, 1.72);
  // Five feathers: each tip a little shorter than the one before it, with a notch between two of them.
  const tips = [
    [-0.02, 1.38, -0.16, 1.56],
    [-0.16, 1.2, -0.34, 1.34],
    [-0.27, 1.0, -0.47, 1.08],
    [-0.36, 0.78, -0.57, 0.8],
    [-0.42, 0.55, -0.62, 0.5],
  ];
  for (const [nx, ny, tx, ty] of tips) {
    s.lineTo(nx!, ny!);
    s.quadraticCurveTo((nx! + tx!) / 2 + 0.03, (ny! + ty!) / 2 + 0.1, tx!, ty!);
  }
  s.quadraticCurveTo(-0.6, 0.2, -0.45, 0);
  return new THREE.ShapeGeometry(s, 8);
}

const along = new THREE.Vector3();
const edge = new THREE.Vector3();
const flat = new THREE.Vector3();
const basis = new THREE.Matrix4();
const spread = new THREE.Quaternion();
const rest = new THREE.Quaternion();

/** The turn that lays a wing with its length along `length` and its front edge to `front`. */
function pose(out: THREE.Quaternion, length: THREE.Vector3, front: THREE.Vector3): void {
  length.normalize();
  flat.crossVectors(front, length).normalize();
  front.crossVectors(length, flat);
  out.setFromRotationMatrix(basis.makeBasis(front, length, flat));
}

/**
 * The crow of the welcome scene (SceneProps.kt): it comes down on beating wings, lands on the stone and folds
 * them along its back. It faces the way it flies, toward +x.
 */
export function Crow({ state, time }: { state: { current: CrowState }; time: { current: number } }) {
  const palette = usePalette();
  const group = useRef<THREE.Group>(null!);
  const wings = useRef<(THREE.Group | null)[]>([]);
  const head = useRef<THREE.Group>(null!);
  const folded = useRef(1);
  const shapes = useMemo(() => ({ body: bodyShape(), head: headShape(), wing: wingShape() }), []);
  // Black on a black sky: the moon behind it draws its outline, and a sheen on the feathers gives it a body.
  const feathers = useMemo(() => {
    const m = new THREE.MeshStandardMaterial({ color: palette.carve, roughness: 0.42, metalness: 0.15, side: THREE.DoubleSide });
    moonRim(m, palette, 0.5);
    return m;
  }, [palette]);
  useEffect(() => () => (Object.values(shapes).forEach((g) => g.dispose()), feathers.dispose()), [shapes, feathers]);

  useFrame((frame, delta) => {
    // A scene that draws only on scroll (reduced motion) has no frames to ease over: there the pose is set.
    const ease = (from: number, to: number, rate: number) =>
      frame.frameloop === "always" ? THREE.MathUtils.damp(from, to, rate, delta) : to;
    const s = state.current;
    group.current.visible = s.visible;
    if (!s.visible) return;
    group.current.position.copy(s.position);
    folded.current = ease(folded.current, s.flying > 0 ? 0 : 1, 9);
    const f = folded.current;
    const lift = (1 - f) * (0.25 + 0.85 * Math.sin(time.current * 26)) + f * 0.12;
    wings.current.forEach((w, i) => {
      if (!w) return;
      const side = i === 0 ? 1 : -1;
      // Open, the wing stands out from the body and beats; folded, it lies back along the flank, its front edge down.
      pose(spread, along.set(0, Math.sin(lift), side * Math.cos(lift)), edge.set(1, 0, 0));
      pose(rest, along.set(-0.98, -0.12, side * 0.02), edge.set(0, -0.93, side * 0.36));
      w.quaternion.slerpQuaternions(spread, rest, f);
      w.position.set(0.25 + 0.12 * f, 0.24 - 0.08 * f, side * (0.24 + 0.05 * f));
      w.scale.set(1 - f * 0.42, 1 - f * 0.2, 1);
    });
    // The body pitches up as it brakes to land.
    group.current.rotation.z = (1 - f) * 0.25;
    head.current.rotation.y = ease(head.current.rotation.y, s.head * 0.8, 14);
  });

  return (
    <group ref={group} scale={0.62}>
      <mesh geometry={shapes.body} material={feathers} />
      <group ref={head} position={[0.72, 0.52, 0]}>
        <mesh geometry={shapes.head} material={feathers} />
        {[1, -1].map((side) => (
          <mesh key={side} position={[0.12, 0.08, side * 0.19]}>
            <sphereGeometry args={[0.042, 10, 8]} />
            <meshBasicMaterial color={palette.paper} />
          </mesh>
        ))}
      </group>
      {[0.24, -0.24].map((zz, i) => (
        <group key={zz} ref={(g) => void (wings.current[i] = g)} position={[0.25, 0.24, zz]}>
          <mesh geometry={shapes.wing} material={feathers} />
        </group>
      ))}
    </group>
  );
}
