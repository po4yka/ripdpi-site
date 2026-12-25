import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";

import { useHydrated, useReducedMotion, useSaveData, useWebGL2 } from "~/lib/environment";
import { SceneBoundary } from "~/scene/SceneBoundary";
import { APK_URL, CHAPTERS, DESCRIPTION, RELEASES_URL, REPO_URL, SITE, TITLE, type Chapter } from "~/story/chapters";
import { Details, Footer } from "~/story/Details";
import { Drawing } from "~/story/Drawings";
import { FAQ } from "~/story/content";
import { DownloadButton } from "~/story/DownloadButton";
import { Mark } from "~/story/Mark";
import type { TitlePlace } from "~/story/opening";
import { PhoneCode, ReleaseLine } from "~/story/Release";
import { DOWNLOAD_URL, RELEASE } from "~/story/release-data";
import { chapterPosition, chapterShown, setStoryProgress, smoothstep, story } from "~/story/progress";
import { useOpening } from "~/story/useOpening";

gsap.registerPlugin(ScrollTrigger, useGSAP);

// three.js and R3F load only in the browser, after the prerendered page is on screen.
const StoryScene = lazy(() => import("~/scene/StoryScene"));

export function meta() {
  return [
    { title: TITLE },
    { name: "description", content: DESCRIPTION },
    { tagName: "link", rel: "canonical", href: `${SITE}/` },
    { tagName: "link", rel: "alternate", type: "text/markdown", href: "/index.md" },
    { property: "og:type", content: "website" },
    { property: "og:title", content: TITLE },
    { property: "og:description", content: DESCRIPTION },
    { property: "og:url", content: `${SITE}/` },
    { property: "og:image", content: `${SITE}/og.jpg` },
    { property: "og:image:width", content: "1200" },
    { property: "og:image:height", content: "630" },
    { name: "twitter:card", content: "summary_large_image" },
    {
      "script:ld+json": {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "SoftwareApplication",
            name: "RIPDPI",
            description: DESCRIPTION,
            url: `${SITE}/`,
            image: `${SITE}/og.jpg`,
            operatingSystem: "Android 8.1+",
            applicationCategory: "UtilitiesApplication",
            downloadUrl: DOWNLOAD_URL,
            softwareVersion: RELEASE?.tag,
            sameAs: REPO_URL,
            // Of the file above. Without release facts the page names no licence for it.
            license: RELEASE ? `${REPO_URL}/blob/${RELEASE.tag}/LICENSE` : undefined,
            isAccessibleForFree: true,
            offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
            author: { "@type": "Person", name: "po4yka", url: "https://github.com/po4yka" },
          },
          {
            "@type": "FAQPage",
            mainEntity: FAQ.map((item) => ({
              "@type": "Question",
              name: item.q,
              acceptedAnswer: { "@type": "Answer", text: item.a },
            })),
          },
        ],
      },
    },
  ];
}

/**
 * A chapter's words. Once the 3D scene is on screen the caption stands in the landscape, so the heading here is for
 * screen readers and search only; before that, and without WebGL, it is the caption on screen. The note is a
 * subtitle at the foot of the frame.
 */
function Caption({ chapter, first, inScene }: { chapter: Chapter; first: boolean; inScene: boolean }) {
  const Heading = first ? "h1" : "h2";
  return (
    // The first screen has no scroll cue on a narrow screen, and its words need the room.
    <div
      className={`relative mx-auto flex h-full w-full max-w-(--content-max) flex-col px-(--gutter) pt-[16vh] pb-[7vh] ${chapter.facts ? "foot:pb-3" : ""}`}
    >
      <Heading
        {...(inScene ? {} : { "data-fade": "" })}
        className={
          inScene
            ? "sr-only"
            : first
              ? "first-title"
              : "text-[clamp(3.25rem,min(11vw,17vh),10.5rem)] leading-[0.92] font-semibold tracking-[-0.045em] text-balance"
        }
      >
        {/* The opening moves the words inside the heading, so it does not work against the fade of the heading. */}
        {first ? <span data-title className="block">{chapter.caption}</span> : chapter.caption}
      </Heading>
      <div data-fade className="mt-auto flex flex-col items-start gap-6">
        {chapter.note && chapter.facts && <Opening note={chapter.note} facts={chapter.facts} />}
        {chapter.note && !chapter.facts && (
          <p className="night-plate max-w-[34ch] border-l border-current/35 pl-4 font-mono text-[clamp(0.9375rem,1.25vw,1.125rem)] leading-relaxed text-pretty">
            {chapter.note}
          </p>
        )}
        {chapter.id === "get" && (
          // Hidden, not only clear, until its chapter: links nobody can see must not take focus or clicks.
          <div data-interactive data-words className="pointer-events-auto flex items-end gap-12">
          <div className="flex flex-col items-start gap-4 md:gap-6">
            <DownloadButton href={DOWNLOAD_URL} />
            <ReleaseLine />
            <p className="night-plate font-mono text-sm leading-relaxed text-night-light/80 max-[359px]:mr-8 max-[359px]:text-xs [@media(max-height:500px)]:max-w-[36ch]">
              For arm64 phones, almost all since 2017 ·{" "}
              <a href={RELEASES_URL} className="whitespace-nowrap underline decoration-current/40 underline-offset-4 hover:decoration-current">
                other builds
              </a>
              <br />
              Android 8.1+ · {RELEASE?.license && `${RELEASE.license} · `}
              <a href={REPO_URL} className="whitespace-nowrap underline decoration-current/40 underline-offset-4 hover:decoration-current">
                source code
              </a>
            </p>
          </div>
          <PhoneCode />
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * The words of the first screen: what the app is, what it costs, and the two ways on. Where the frame is wide they
 * stand under the moon, to the right of the stone (it grows with the height of the frame, so they keep 20vh from the
 * middle); on a tall one they stand at the foot, over a shade of their own.
 */
function Opening({ note, facts }: { note: string; facts: string }) {
  return (
    <div data-opening className="relative isolate flex flex-col self-stretch items-start gap-3 short:gap-2 stage:ml-[min(50%+20vh,100%-19.5rem)] stage:gap-4 stage:short:ml-[calc(50%+20vh)] stage:short:gap-2.5 stage:short:pr-6">
      {/* The hem of the ghost goes into the night here, so the words read over it. */}
      <div aria-hidden="true" className="absolute inset-x-[calc(var(--gutter)*-1)] -top-10 -bottom-6 -z-10 bg-[linear-gradient(to_top,var(--night)_calc(100%-3rem),transparent)] stage:hidden" />
      <p className="text-[clamp(1.125rem,5.4vw,1.75rem)] leading-[1.2] font-medium tracking-[-0.02em] text-balance stage:text-[clamp(1.25rem,2.3vw,1.875rem)]">{note}</p>
      <p className="font-mono text-xs leading-normal text-balance opacity-85">{facts}</p>
      {/* Hidden once the chapter is gone, as the links of the last chapter are until it comes. */}
      <div data-interactive className="pointer-events-auto flex flex-col items-start gap-1 stage:mt-1">
        <DownloadButton />
        <a
          href="#wall"
          data-goto="wall"
          className="inline-flex min-h-11 items-center font-mono text-sm underline decoration-current/40 underline-offset-4 hover:decoration-current"
        >
          See how it works
        </a>
      </div>
    </div>
  );
}

export default function Home() {
  const root = useRef<HTMLDivElement>(null);
  const storyEl = useRef<HTMLDivElement>(null);
  const hydrated = useHydrated();
  // A scene that failed or lost its context counts as no WebGL: the page goes on with the line drawings.
  const [sceneFailed, setSceneFailed] = useState(false);
  const failScene = useCallback(() => setSceneFailed(true), []);
  const saveData = useSaveData();
  const webgl = useWebGL2() && !saveData && !sceneFailed;
  const reduced = useReducedMotion();
  // The pause button stops all that moves by itself. Scrolling still moves the story: that motion is the reader's.
  const [paused, setPaused] = useState(false);
  const loops = useRef<gsap.core.Tween[]>([]);
  // Where the first caption stands in the scene, once the scene has drawn it.
  const [title, setTitle] = useState<TitlePlace | null>(null);
  // Then the opening hands the page over: only after it is the story on screen the scene's.
  const [opened, setOpened] = useState(false);
  const inScene = webgl && opened;

  useGSAP(
    () => {
      const words = gsap.utils.toArray<HTMLElement>("[data-chapter]").map((section) => ({
        fades: [...section.querySelectorAll<HTMLElement>("[data-fade]")],
        links: [...section.querySelectorAll<HTMLElement>("[data-interactive]")],
      }));
      const rail = gsap.utils.toArray<HTMLElement>("[data-rail]");
      const cue = root.current?.querySelector<HTMLElement>("[data-cue]");
      const nav = root.current?.querySelector<HTMLElement>("[data-rail-nav]");
      const frames = gsap.utils.toArray<HTMLElement>("[data-frame]");
      const header = root.current?.querySelector<HTMLElement>("[data-header]");
      let current = 0;
      // This can run for every frame, so it writes only what changed. It asks the element and not a copy of the last
      // value, because the opening moves some of these words too.
      const write = (el: HTMLElement, name: "opacity" | "transform" | "visibility", value: string) => {
        if (el.style[name] !== value) el.style[name] = value;
      };
      // Every chapter's words fade by the same timing as its 3D caption, from the same story position.
      const showWords = (c: number) => {
        words.forEach(({ fades, links }, i) => {
          const a = Number(chapterShown(i, c).toFixed(3));
          const y = Math.round((1 - a) * (c < i ? 160 : -160)) / 10;
          fades.forEach((el) => {
            write(el, "opacity", String(a));
            write(el, "transform", reduced ? "" : `translateY(${y}px)`);
          });
          links.forEach((el) => write(el, "visibility", a > 0.5 ? "visible" : "hidden"));
        });
        // One download is the main one at a time: the header's stays quiet while the first screen shows its own.
        const quiet = String(chapterShown(0, c) > 0.5);
        if (header && header.dataset.quiet !== quiet) header.dataset.quiet = quiet;
      };
      // The scene runs a little behind the scroll. While it is on screen it leads the words, so both change together.
      // With no scene, under reduced motion and once the scene is off screen, the words follow the scroll itself.
      const led = inScene && !reduced;
      let away = false;
      if (led) story.onFrame = (c) => void (away || showWords(c));
      const apply = (progress: number) => {
        setStoryProgress(progress);
        const c = chapterPosition(progress);
        if (!led || away) showWords(c);
        // A chapter is the current one from the moment its words come in.
        current = Math.min(CHAPTERS.length - 1, Math.floor(c + 0.12));
        rail.forEach((a, i) => {
          const is = String(i === current);
          if (a.getAttribute("aria-current") !== is) a.setAttribute("aria-current", is);
        });
        if (cue) write(cue, "opacity", String(1 - smoothstep(0, 0.02, progress)));
      };
      const trigger = ScrollTrigger.create({
        trigger: storyEl.current,
        start: "top top",
        end: "bottom bottom",
        onUpdate: (self) => apply(self.progress),
      });
      apply(trigger.progress);
      if (led) showWords(story.shown);

      // Off screen the scene draws no frames, so it may stop on the way: the words go on without it, and it goes
      // straight to its place before it comes back.
      const leave = (gone: boolean) => {
        if (gone === away) return;
        away = gone;
        story.cut = true;
        if (gone) showWords(chapterPosition(story.progress));
      };
      // When the story ends, the scene scrolls away. The fixed words go up with it, and the rail goes out.
      const end = ScrollTrigger.create({
        trigger: "[data-details]",
        start: "top bottom",
        end: "top top",
        onUpdate: (self) => {
          leave(self.progress === 1);
          frames.forEach((f) => (f.style.translate = `0 ${(-self.progress * window.innerHeight).toFixed(1)}px`));
          // Over the plain page the header stands on the night, so the text passes under it, not through it.
          if (header) header.dataset.solid = String(self.progress > 0.92);
          if (!nav) return;
          nav.style.opacity = String(1 - smoothstep(0, 0.3, self.progress));
          nav.style.visibility = self.progress < 0.3 ? "visible" : "hidden";
        },
      });

      leave(end.progress === 1);

      // The reader's scroll draws the cable of the graveyard's gate, from the story into the plain page.
      const cable = root.current!.querySelector<SVGPathElement>("[data-cable]");
      if (cable && !reduced) {
        // On a narrow screen most of the cable lies left of the frame: that part is there from the start.
        const box = cable.getBoundingClientRect();
        gsap.fromTo(
          cable,
          { strokeDasharray: 1, strokeDashoffset: 1 - Math.max(0, -box.left) / box.width },
          { strokeDashoffset: 0, ease: "none", scrollTrigger: { trigger: ".threshold", start: "top bottom", end: "top 45%", scrub: true } },
        );
      }

      // To a chapter: just past its start, where its words are in and its scene has all its play ahead.
      // While a smooth scroll runs, `goal` is where it ends, so quick key presses add up; the reader's own scroll
      // drops it.
      // The page under the story is the last stop, one after the last chapter.
      const DETAILS = CHAPTERS.length;
      const details = root.current!.querySelector<HTMLElement>("[data-details]")!;
      const detailsTop = () => Math.round(details.getBoundingClientRect().top + window.scrollY);
      let goal: { chapter: number; top: number } | null = null;
      const dropGoal = () => void (goal = null);
      // The address names the chapter, so it can be shared. Replaced, not pushed: Back must leave the page.
      const name = (i: number) =>
        history.replaceState(history.state, "", i ? `#${i === DETAILS ? "features" : CHAPTERS[i]!.id}` : location.pathname + location.search);
      const onScrollEnd = () => {
        if (goal && Math.abs(window.scrollY - goal.top) < 2) goal = null;
        // An address that names a chapter follows the reader's own scroll too.
        const named = CHAPTERS.findIndex((chapter) => `#${chapter.id}` === location.hash);
        const left = location.hash === "#features" && window.scrollY <= trigger.end;
        if (!goal && (left || (named >= 0 && named !== current))) name(current);
      };
      const go = (i: number) => {
        const top = i === DETAILS ? detailsTop() : trigger.start + ((trigger.end - trigger.start) * (i ? i + 0.12 : 0)) / CHAPTERS.length;
        goal = { chapter: i, top };
        window.scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
        name(i);
      };
      const links = gsap.utils.toArray<HTMLElement>("[data-goto]");
      const onLink = (e: MouseEvent) => {
        e.preventDefault();
        go(CHAPTERS.findIndex((chapter) => chapter.id === (e.currentTarget as HTMLElement).dataset.goto));
      };
      const onRail = (e: MouseEvent) => {
        e.preventDefault();
        go(rail.indexOf(e.currentTarget as HTMLElement));
      };
      // The arrow and page keys step by chapter: the story is too long to walk in key-sized scrolls.
      const onKey = (e: KeyboardEvent) => {
        if (e.defaultPrevented) return;
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return dropGoal();
        // Not every browser tells the end of a scroll, so a goal that is reached goes here too.
        if (goal && Math.abs(window.scrollY - goal.top) < 2) goal = null;
        const top = detailsTop();
        // Past the top of the plain page the keys scroll it as usual.
        if (window.scrollY > top + 2) return;
        const step = e.key === "ArrowDown" || e.key === "PageDown" ? 1 : e.key === "ArrowUp" || e.key === "PageUp" ? -1 : 0;
        // Between the last chapter and the plain page, a step goes to the one that lies that way.
        const under = window.scrollY > (step < 0 ? trigger.end + 2 : top - 2);
        const to = (goal?.chapter ?? (under ? DETAILS : current)) + step;
        if (!step) return dropGoal();
        // A key held down goes one chapter at a time, not through all of them at once.
        if (e.repeat && goal) return e.preventDefault();
        // From the top of the plain page down, the keys are the browser's own again.
        if (to > DETAILS && goal) return e.preventDefault();
        if (to < 0 || to > DETAILS) return;
        e.preventDefault();
        go(to);
      };
      rail.forEach((a) => a.addEventListener("click", onRail));
      links.forEach((a) => a.addEventListener("click", onLink));
      window.addEventListener("keydown", onKey);
      window.addEventListener("scrollend", onScrollEnd);
      window.addEventListener("wheel", dropGoal, { passive: true });
      window.addEventListener("pointerdown", dropGoal);
      window.addEventListener("resize", dropGoal);
      return () => {
        story.onFrame = undefined;
        rail.forEach((a) => a.removeEventListener("click", onRail));
        links.forEach((a) => a.removeEventListener("click", onLink));
        window.removeEventListener("keydown", onKey);
        window.removeEventListener("scrollend", onScrollEnd);
        window.removeEventListener("wheel", dropGoal);
        window.removeEventListener("pointerdown", dropGoal);
        window.removeEventListener("resize", dropGoal);
      };
    },
    { scope: root, dependencies: [reduced, inScene], revertOnUpdate: true },
  );

  // The scroll cue nods, and the line drawings move, until the reader pauses them.
  useGSAP(
    () => {
      loops.current = [];
      if (reduced) return;
      const loop = { ease: "sine.inOut", repeat: -1, yoyo: true };
      const select = gsap.utils.selector(root);
      loops.current.push(gsap.to(select("[data-cue-arrow]"), { ...loop, y: 6, duration: 0.9 }));
      // The line drawings, where they stand in for the scene: the ghosts float and the scanner sweeps.
      select("[data-bob]").forEach((el) => {
        loops.current.push(gsap.to(el, { ...loop, y: -5, duration: 1.7, delay: gsap.utils.random(0, 3) }));
      });
      select("[data-sweep]").forEach((el) => {
        loops.current.push(gsap.fromTo(el, { rotation: -8, svgOrigin: "214 82" }, { ...loop, rotation: 10, svgOrigin: "214 82", duration: 2.4 }));
      });
    },
    { scope: root, dependencies: [reduced, webgl], revertOnUpdate: true },
  );
  // After the tweens above are made, so a pause also holds the ones that a failed scene brings in.
  useEffect(() => {
    loops.current.forEach((tween) => tween.paused(paused));
  }, [paused, reduced, webgl]);

  useOpening({ root, hydrated, webgl, reduced, paused, title, opened, onOpen: setOpened });

  return (
    <div ref={root} className="relative bg-night text-night-light">
      <a
        href="#features"
        className="sr-only font-mono text-sm focus:not-sr-only focus:fixed focus:top-4 focus:left-1/2 focus:z-30 focus:-translate-x-1/2 focus:bg-night focus:px-5 focus:py-3"
      >
        Skip the story
      </a>
      <header
        data-header
        data-quiet="true"
        className="group/header fixed inset-x-0 top-0 z-20 mx-auto flex max-w-(--content-max) items-center justify-between gap-2 px-(--gutter) py-5 font-mono text-xs tracking-[0.14em] uppercase data-[solid=true]:bg-night"
      >
        <a href="/" className="flex items-center gap-2.5">
          <img src="/favicon.svg" alt="" className="size-5" />
          RIPDPI
        </a>
        <nav aria-label="Page" className="ml-auto flex bg-night/80 sm:mr-4 sm:gap-2">
          <a href="#features" className="flex min-h-10 items-center px-1.5 underline-offset-4 hover:underline max-sm:tracking-normal sm:px-3">
            Features
          </a>
          <a href="#questions" className="flex min-h-10 items-center px-3 underline-offset-4 hover:underline max-sm:hidden">
            Questions
          </a>
        </nav>
        {/* Quiet on the first screen, which has the large download, and in the signal colour after it. */}
        <a
          href={APK_URL}
          className="flex min-h-10 items-center bg-signal-night px-4 font-medium text-night transition-[background-color,color,box-shadow,filter,scale] group-data-[quiet=true]/header:bg-night/80 group-data-[quiet=true]/header:text-night-light group-data-[quiet=true]/header:inset-ring group-data-[quiet=true]/header:inset-ring-current/45 duration-(--duration-quick) ease-(--ease-standard) hover:brightness-110 active:scale-[0.96]"
        >
          Download
        </a>
      </header>

      {/* The rail: one tick for each chapter, the current one in the signal colour. */}
      <div data-rail-nav className="fixed top-1/2 right-1 z-20 flex -translate-y-1/2 flex-col items-end sm:right-4">
      <nav aria-label="Chapters" className="flex flex-col">
        {CHAPTERS.map((chapter) => (
          <a
            key={chapter.id}
            href={`#${chapter.id}`}
            data-rail
            aria-label={chapter.caption}
            className="group relative flex h-7 w-9 items-center justify-end pr-2 [@media(pointer:coarse)_and_(min-height:650px)]:h-9 [@media(max-height:500px)]:h-6"
          >
            {/* The name of the chapter, for a pointer or the keyboard; a screen reader has it from the label. */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute right-full mr-1 bg-night px-3 py-1.5 font-mono text-xs whitespace-nowrap opacity-0 transition-opacity duration-(--duration-quick) group-hover:opacity-100 group-focus-visible:opacity-100"
            >
              {chapter.caption}
            </span>
            <span className="block h-0.5 w-3 bg-current opacity-45 transition-[width,opacity] duration-(--duration-quick) ease-(--ease-standard) group-hover:w-5 group-hover:opacity-100 group-aria-[current=true]:w-6 group-aria-[current=true]:bg-signal-night group-aria-[current=true]:opacity-100" />
          </a>
        ))}
      </nav>
      {hydrated && !reduced && (
        <button
          type="button"
          aria-label={paused ? "Play motion" : "Pause motion"}
          onClick={() => setPaused((p) => !p)}
          className="flex size-10 cursor-pointer items-center justify-end pr-2 opacity-70 hover:opacity-100"
        >
          <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 fill-current">
            <path d={paused ? "M2 0 12 6 2 12Z" : "M1 0h3.5v12H1zM7.5 0H11v12H7.5z"} />
          </svg>
        </button>
      )}
      </div>

      {/* Shown on the first screen only, and only where the page can take it away again. On a tall screen the words
          and "See how it works" stand in its place. */}
      {hydrated && (
        <div
          data-cue
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 bottom-6 z-10 flex flex-col items-center gap-1 font-mono text-xs tracking-[0.14em] uppercase foot:hidden"
        >
          Scroll
          <span data-cue-arrow>↓</span>
        </div>
      )}

      <main>
      <div ref={storyEl} className="relative">
      {/* Scene layer: stays on screen for the whole story. Without WebGL it is empty, and the frames draw the story. */}
      <div className="sticky top-0 h-dvh overflow-hidden" aria-hidden="true">
        {webgl && (
          <div data-scene className={inScene ? "absolute inset-0" : "absolute inset-0 opacity-0"}>
            <SceneBoundary onFail={failScene}>
              <Suspense fallback={null}>
                <StoryScene animate={!reduced && !paused} still={reduced} onReady={setTitle} onLost={failScene} />
              </Suspense>
            </SceneBoundary>
          </div>
        )}
        {/* The foot of the frame goes back into the night, so the notes read over the grass, and the scene has no
            edge where the plain page takes over from it. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[32vh] bg-linear-to-t from-night via-night/60 via-35% to-transparent" />
      </div>

      {/* The sections give the story its scroll length. In the browser their words sit in one fixed frame and
          cross-fade by story position; without JavaScript each section shows its own words as it passes. */}
      <div className="pointer-events-none relative -mt-[100dvh]">
        {CHAPTERS.map((chapter, i) => (
          <section key={chapter.id} id={chapter.id} data-chapter className="h-[170vh]">
            <div data-frame className={hydrated ? "pointer-events-none fixed inset-0" : "sticky top-0 h-dvh"}>
              {/* Behind the words: the mark on the first chapter, until its lines stand on the stone of the scene; without WebGL the mark stays, and each later chapter has its line drawing. */}
              <div data-fade className="absolute inset-0">
                {/* A new element for each kind of mark: one that moved from its own place to the place of the stone would count
                    as a layout shift, and one that goes back would still have the lines of the stone. */}
                {i === 0 ? !inScene && <Mark key={`${webgl} ${reduced}`} /> : !webgl && <Drawing id={chapter.id} />}
              </div>
              <Caption chapter={chapter} first={i === 0} inScene={inScene} />
            </div>
          </section>
        ))}
      </div>
      </div>

      <Details />
      </main>
      <Footer />
    </div>
  );
}
