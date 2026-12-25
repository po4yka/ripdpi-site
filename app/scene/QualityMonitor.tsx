import { useFrame } from "@react-three/fiber";
import { useEffect } from "react";

import { createPaceWatch } from "./quality";

/** Outside the component: it goes away while the scene is off screen, and must remember what a step did to the pace. */
const watch = createPaceWatch();

/** For work between two frames that is over soon, as the warm-up of the shaders: no lower quality would make it shorter. */
export const skipFrame = watch.skip;

/** Watches the frame rate of the running scene, and asks for a lower quality while it stays low. */
export function QualityMonitor({ onDecline }: { onDecline: () => void }) {
  useEffect(() => {
    // Hidden tabs get no frames, and the first ones after the return are slow whatever the scene costs.
    document.addEventListener("visibilitychange", watch.rest);
    return () => {
      document.removeEventListener("visibilitychange", watch.rest);
      watch.rest();
    };
  }, []);
  useFrame(() => {
    if (watch.frame(performance.now())) onDecline();
  });
  return null;
}
