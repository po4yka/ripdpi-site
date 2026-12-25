import { PerformanceMonitor } from "@react-three/drei";

/** Watches the frame rate of the running scene, and asks for a lower quality while it stays low. */
export function QualityMonitor({ onDecline }: { onDecline: () => void }) {
  return <PerformanceMonitor onDecline={onDecline} />;
}
