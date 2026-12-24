import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";

import { resolveCssColor } from "~/lib/environment";
import { APP_ICONS } from "./appIcons";
import { usePalette, type Palette } from "./kit";

/**
 * Simplified views of the RIPDPI app for the phones of the story. The words, the order and the icons are the app's own
 * (StatusScreen.kt, RipDpiConnectionActuator.kt, DiagnosticsScanSection.kt); what does not read from a few metres away
 * is left out, not replaced.
 */

/** The width of a screen's drawing in its own pixels. The largest shot shows a screen at about 400 device pixels. */
const W = 512;
const MARGIN = 20;
const SANS = '"Geist Variable", sans-serif';
const MONO = '"Geist Mono Variable", monospace';

interface Pen {
  g: CanvasRenderingContext2D;
  /** The height of this drawing. */
  h: number;
  tone: Record<"body" | "background" | "foreground" | "muted" | "outline" | "border" | "surface" | "high" | "action" | "onAction" | "signal" | "danger", string>;
}

function tones(palette: Palette): Pen["tone"] {
  // The danger role at the strength of the scene's lights: the token itself is too dark for words on a night screen.
  const glow = palette.dangerGlow;
  const danger = glow.clone().multiplyScalar(1 / Math.max(glow.r, glow.g, glow.b));
  return {
    body: `#${palette.ink.getHexString()}`,
    background: resolveCssColor("--background"),
    foreground: resolveCssColor("--foreground"),
    muted: resolveCssColor("--muted-foreground"),
    outline: resolveCssColor("--outline"),
    border: resolveCssColor("--border"),
    surface: resolveCssColor("--surface"),
    high: resolveCssColor("--surface-highest"),
    action: resolveCssColor("--action"),
    onAction: resolveCssColor("--action-foreground"),
    signal: resolveCssColor("--signal-night"),
    danger: `#${danger.getHexString()}`,
  };
}

function box({ g }: Pen, x: number, y: number, w: number, h: number, r: number, paint: { fill?: string; line?: string }): void {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  if (paint.fill) {
    g.fillStyle = paint.fill;
    g.fill();
  }
  if (paint.line) {
    g.strokeStyle = paint.line;
    g.lineWidth = 3;
    g.stroke();
  }
}

function text({ g }: Pen, words: string, x: number, y: number, font: string, color: string, align: CanvasTextAlign = "left", spacing = 0): void {
  g.font = font;
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = "middle";
  g.letterSpacing = `${spacing}px`;
  g.fillText(words, x, y);
}

function icon({ g }: Pen, name: keyof typeof APP_ICONS, x: number, y: number, size: number, color: string): void {
  g.save();
  g.translate(x, y);
  g.scale(size / 960, size / 960);
  g.fillStyle = color;
  g.fill(new Path2D(APP_ICONS[name]));
  g.restore();
}

/** The body of a screen, and the bar at its foot with the app's four places. */
function frame(pen: Pen, place: "status" | "diagnostics"): void {
  const { g, h, tone } = pen;
  g.fillStyle = tone.background;
  g.fillRect(0, 0, W, h);
  g.fillStyle = tone.body;
  g.beginPath();
  g.arc(W / 2, 40, 13, 0, Math.PI * 2);
  g.fill();

  const top = h - 118;
  g.fillStyle = tone.border;
  g.fillRect(0, top, W, 3);
  (["status", "connection", "diagnostics", "settings"] as const).forEach((name, i) => {
    const x = (W / 4) * (i + 0.5);
    const on = name === place;
    if (on) box(pen, x - 52, top + 22, 104, 68, 34, { fill: tone.high });
    icon(pen, name, x - 27, top + 29, 54, on ? tone.foreground : tone.muted);
  });
}

/** The cable of the app's connection card: a socket with five lamps, and a plug that sits in it when connected. */
function cable(pen: Pen, x: number, y: number, w: number, connected: boolean): void {
  const { g, tone } = pen;
  g.save();
  g.beginPath();
  g.rect(x, y - 60, w, 120);
  g.clip();
  const plug = x + w * (connected ? 0.6 : 0.72);
  g.lineWidth = 20;
  g.lineCap = "butt";
  g.strokeStyle = connected ? tone.signal : tone.high;
  g.globalAlpha = connected ? 0.55 : 1;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x + w * 0.22, y);
  g.moveTo(plug + 60, y);
  g.bezierCurveTo(plug + 110, y, plug + 120, y + 14, x + w, y + 10);
  g.stroke();
  g.globalAlpha = 1;
  // The plug, and its latch.
  g.fillStyle = tone.foreground;
  g.fillRect(plug - 8, y - 17, 34, 34);
  g.beginPath();
  g.roundRect(plug + 18, y - 24, 60, 48, 8);
  g.fill();
  g.beginPath();
  g.moveTo(plug + 2, y - 17);
  g.lineTo(plug + 40, y - 34);
  g.lineTo(plug + 52, y - 24);
  g.fill();
  // The socket stands over the tip of the plug.
  box(pen, x + w * 0.2, y - 42, w * 0.4, 84, 10, { fill: tone.outline });
  box(pen, x + w * 0.2 + 12, y - 17, w * 0.4 - 24, 34, 17, { fill: tone.background });
  for (let i = 0; i < 5; i++) {
    g.fillStyle = connected ? tone.signal : tone.high;
    g.beginPath();
    g.arc(x + w * (0.4 + (i - 2) * 0.069), y, 11, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

const two = (n: number) => String(n).padStart(2, "0");

/** The Status screen: whether the phone is connected, the seconds of the session, and a finger on the button or not. */
export function drawStatus(pen: Pen, connected: boolean, seconds: number, touched: boolean): void {
  const { tone } = pen;
  frame(pen, "status");
  text(pen, "RIPDPI", MARGIN + 6, 88, `500 30px ${SANS}`, tone.muted, "left", 3);
  const [x, w] = [MARGIN + 22, W - 2 * (MARGIN + 22)];
  box(pen, MARGIN, 122, W - 2 * MARGIN, 560, 36, { line: tone.border });

  icon(pen, connected ? "check" : "offline", x - 6, 158, 56, tone.foreground);
  text(pen, connected ? "Connected" : "Disconnected", x + 58, 188, `700 ${connected ? 64 : 54}px ${SANS}`, tone.foreground);
  text(pen, "Whole device · Direct", x, 252, `400 34px ${SANS}`, tone.muted);

  box(pen, x, 290, w, 236, 24, { line: tone.border });
  if (connected) {
    const clock = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60].map(two).join(":");
    text(pen, clock, W / 2, 350, `500 80px ${MONO}`, tone.foreground, "center");
  }
  cable(pen, x + 2, connected ? 452 : 408, w - 4, connected);

  if (connected) box(pen, x, 552, w, 104, 34, { line: tone.outline, fill: touched ? tone.high : undefined });
  else box(pen, x, 552, w, 104, 34, { fill: touched ? tone.muted : tone.action });
  text(pen, connected ? "Disconnect" : "Connect", W / 2, 606, `600 50px ${SANS}`, connected ? tone.foreground : tone.onAction, "center");

  box(pen, MARGIN, 706, W - 2 * MARGIN, 94, 24, { fill: tone.surface });
  text(pen, "Connection health", x, 754, `500 40px ${SANS}`, tone.foreground);
}

/** The probes of the Diagnostics screen in the order that a connection makes them, one for each post up to the break. */
const PROBES = ["Network check", "DNS lookup", "TCP connection", "TLS handshake"];

/** The Diagnostics screen in a scan: the first `done` probes have a result, and the last probe of all fails. */
export function drawDiagnostics(pen: Pen, done: number): void {
  const { g, tone } = pen;
  frame(pen, "diagnostics");
  text(pen, "Diagnostics", MARGIN + 6, 112, `500 66px ${SANS}`, tone.foreground);
  text(pen, "LIVE RESULTS", MARGIN + 6, 184, `500 32px ${SANS}`, tone.muted, "left", 2);
  PROBES.forEach((name, i) => {
    const y = 220 + i * 148;
    const known = i < done;
    const failed = known && i === PROBES.length - 1;
    box(pen, MARGIN, y, W - 2 * MARGIN, 132, 26, { fill: known ? tone.high : undefined, line: known ? undefined : tone.border });
    if (!known) return;
    if (failed) {
      g.globalAlpha = 0.22;
      box(pen, MARGIN, y, W - 2 * MARGIN, 132, 26, { fill: tone.danger });
      g.globalAlpha = 1;
      box(pen, MARGIN, y, W - 2 * MARGIN, 132, 26, { line: tone.danger });
    }
    // The app marks a result with a dot and a failure with a square.
    box(pen, MARGIN + 24, y + 52, 28, 28, failed ? 2 : 14, { fill: failed ? tone.danger : tone.signal });
    text(pen, name, MARGIN + 74, y + (failed ? 45 : 68), `500 51px ${SANS}`, tone.foreground);
    if (failed) text(pen, "Failed", MARGIN + 74, y + 97, `600 42px ${MONO}`, tone.danger);
  });
}

/** The strong hues of a screen shine past the bloom threshold, as its lamps do; its words and surfaces stay under it. */
function shine(material: THREE.MeshBasicMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      vec3 c = diffuseColor.rgb;
      diffuseColor.rgb *= 1.0 + 0.6 * (max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)));`,
    );
  };
  material.customProgramCacheKey = () => "phone-screen";
}

type State = [number | boolean, ...(number | boolean)[]];

interface ScreenCanvasProps<S extends State> {
  /** The height of the phone that carries the screen (`Phone`). */
  h: number;
  /** Draws a state. Both functions must keep their identity or be cheap to call: `read` runs on each frame. */
  draw: (pen: Pen, ...state: S) => void;
  /** The state now. The canvas is drawn again only when a value in it changes. */
  read: () => S;
  /** How bright the screen is, from 0 to 1. */
  light?: () => number;
}

/** The lit screen of a phone: a drawing of the app, on a texture. Give it to a `Phone` as its child. */
export function ScreenCanvas<S extends State>({ h, draw, read, light }: ScreenCanvasProps<S>) {
  const palette = usePalette();
  const invalidate = useThree((s) => s.invalidate);
  const [w, tall] = [h * 0.55 - 0.2, h - 0.3];
  const drawn = useRef("");
  const screen = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = Math.round((W * tall) / w);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    // The phones stand at a slant and most are drawn small.
    map.anisotropy = 8;
    const material = new THREE.MeshBasicMaterial({ map });
    shine(material);
    const pen: Pen = { g: canvas.getContext("2d")!, h: canvas.height, tone: tones(palette) };
    return { pen, map, material };
  }, [palette, w, tall]);

  useEffect(() => {
    drawn.current = "";
    let gone = false;
    // A font that nothing on the page has used yet is not there for the first drawing, so the screen is drawn again.
    // One that does not load leaves its fallback, and must not hold back the other.
    void Promise.allSettled([SANS, MONO].map((face) => document.fonts.load(`500 40px ${face}`))).then(() => {
      if (gone) return;
      drawn.current = "";
      invalidate();
    });
    return () => {
      gone = true;
      screen.map.dispose();
      screen.material.dispose();
    };
  }, [screen, invalidate]);

  useFrame(() => {
    if (light) screen.material.color.setScalar(light());
    const state = read();
    const key = state.join();
    if (key === drawn.current) return;
    drawn.current = key;
    draw(screen.pen, ...state);
    screen.map.needsUpdate = true;
  });

  return (
    <mesh material={screen.material} userData={{ noShadow: true }}>
      <planeGeometry args={[w, tall]} />
    </mesh>
  );
}
