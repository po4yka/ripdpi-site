import { expect, test } from "@playwright/test";

import { createPaceWatch } from "../app/scene/quality";

// The decision alone, with made-up frame times: no page and no clock.

/** Frames of a scene that takes `cost` ms to draw, on a screen that shows a new one only at its own beat. */
function* onScreen(hz: number, cost: number): Generator<number> {
  const beat = 1000 / hz;
  let done = 0;
  let shown = 0;
  for (;;) {
    done = Math.max(done + cost, shown);
    const next = Math.max(shown + beat, Math.ceil(done / beat - 1e-6) * beat);
    yield next - shown;
    shown = next;
  }
}
function* every(ms: number): Generator<number> {
  for (;;) yield ms;
}

/** Feeds frames for some seconds, and gives the seconds at which the scene had to step down. */
function run(watch: ReturnType<typeof createPaceWatch>, frames: Iterator<number>, seconds: number) {
  const steps: number[] = [];
  let now = 0;
  while (now < seconds * 1000) {
    now += frames.next().value as number;
    if (watch.frame(clock + now)) steps.push(now / 1000);
  }
  clock += now;
  return steps;
}
let clock = 0;

/** A watch that has seen the scene load and run well. */
function settled(hz = 60) {
  const watch = createPaceWatch();
  expect(run(watch, every(1000 / hz), 5)).toEqual([]);
  return watch;
}

for (const [hz, fps] of [[60, 60], [60, 56], [90, 60], [120, 120], [120, 75], [120, 60], [144, 72], [144, 60], [50, 50], [48, 48]] as const) {
  test(`${fps} fps on a ${hz} Hz screen is good`, () => {
    expect(run(settled(hz), onScreen(hz, 1000 / fps), 30)).toEqual([]);
  });
}

for (const [hz, fps] of [[60, 49], [60, 45], [60, 41], [60, 25], [90, 45], [120, 48], [120, 40], [144, 45]] as const) {
  test(`${fps} fps on a ${hz} Hz screen steps down within 1.7 s`, () => {
    const [first] = run(settled(hz), onScreen(hz, 1000 / fps), 10);
    expect(first).toBeGreaterThan(0.9);
    expect(first).toBeLessThan(1.7);
  });
}

test("a slow start is not judged before the scene has loaded, and each new level gets time to settle", () => {
  const [first, second] = run(createPaceWatch(), onScreen(60, 24), 10);
  expect(first).toBeGreaterThan(3);
  expect(first).toBeLessThan(3.8);
  expect(second! - first!).toBeGreaterThan(2);
  expect(second! - first!).toBeLessThan(2.8);
});

test("long frames among good ones are not a slow scene", () => {
  function* hitches() {
    for (;;) {
      yield 700;
      yield 150;
      for (let i = 0; i < 40; i++) yield 1000 / 60;
    }
  }
  expect(run(settled(), hitches(), 30)).toEqual([]);
});

test("frames that other work holds up do not count, and the scene is still judged by the rest", () => {
  // As a warm-up in a browser that cannot say when a shader is ready: a stall about every 150 ms.
  const warming = (cost: number, skips: boolean) => {
    const watch = settled();
    const frames = onScreen(60, cost);
    let steps = 0;
    for (let i = 1; i <= 300; i++) {
      const stalls = i % 8 === 0;
      if (stalls && skips) watch.skip();
      clock += frames.next().value! + (stalls ? 50 : 0);
      if (watch.frame(clock)) steps++;
    }
    return steps;
  };
  expect(warming(1000 / 60, false)).toBeGreaterThan(0);
  expect(warming(1000 / 60, true)).toBe(0);
  expect(warming(1000 / 40, true)).toBeGreaterThan(0);
});

test("a gap starts the judgement again", () => {
  const watch = settled();
  // Slow for a second each time: not long enough on its own, too long when added up.
  for (let i = 0; i < 5; i++) {
    expect(run(watch, onScreen(60, 24), 1)).toEqual([]);
    watch.rest();
  }
});

test("an even 30 fps gets one step, and no more while it stays the same", () => {
  const watch = settled();
  expect(run(watch, every(1000 / 30), 30)).toHaveLength(1);
  // Also not after the scene was off screen.
  watch.rest();
  expect(run(watch, every(1000 / 30), 30)).toEqual([]);
  // A pace that then gets worse is the scene's own.
  expect(run(watch, onScreen(60, 45), 5)).not.toEqual([]);
});

test("a cap that begins while the scene runs also gets one step", () => {
  // The cap can begin anywhere in the stretch that is judged.
  for (let good = 1; good <= 18; good++) {
    const watch = settled();
    const start = run(watch, every(1000 / 60), good / 60);
    expect([...start, ...run(watch, every(1000 / 30), 30)]).toHaveLength(1);
  }
});

test("a very slow renderer needs few frames to reach the last level", () => {
  // As in quality.spec.ts, where each frame looks at least 300 ms long.
  const watch = createPaceWatch();
  let steps = 0;
  let frames = 0;
  while (steps < 2 && frames < 100) if (watch.frame(300 * ++frames)) steps++;
  expect(frames).toBeLessThanOrEqual(40);
});
