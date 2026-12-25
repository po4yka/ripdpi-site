# ripdpi-site

Landing page for the RIPDPI Android app and its invite-only relay service, served at https://ripdpi.dev.

## Stack

- React 19 and React Router 8 in framework mode with `ssr: false` and `prerender: ["/"]` (`react-router.config.ts`): the page is HTML at build time, then hydrates into the full interactive app. There is no runtime server.
- 3D: three.js with React Three Fiber, drei and postprocessing, under `app/scene/`. Scene modules load only through `React.lazy` after hydration; never import them from a module that the prerender evaluates.
- Motion: GSAP (ScrollTrigger and the other plugins) through `@gsap/react`'s `useGSAP`. Do not add a second animation library.
- Tailwind 4 through `@tailwindcss/vite`; tokens are exposed as utilities in `app/app.css`.
- Build output is `build/client/`, deployed as a Cloudflare Worker with static assets. The only Worker code is `worker/index.ts`: it runs for `/` only (`run_worker_first` in `wrangler.jsonc`), sends `www.ripdpi.dev` to `ripdpi.dev`, and returns the prerendered `/index.md` when the request asks for `Accept: text/markdown`. An unknown path gets `public/404.html`. Keep everything else static.
- English only for now, at `/` (`app/routes/home.tsx`). Story captions live in `app/story/chapters.ts`.

## Commands

- `npm run dev`: local server.
- `npm run check`: typegen, `tsc`, ESLint, and production build. Run it before every commit.
- `npm test`: Playwright tests (`tests/`) of the scene fallbacks, the quality levels, the pause button, the keys and the Worker. They use the installed Chrome and the production build, so run `npm run build` first.
- TypeScript stays on 6.0 until typescript-eslint supports 7.
- Security headers are in `public/_headers`. The build runs `scripts/csp-hashes.mjs`, which puts the hashes of the prerendered inline scripts into the CSP. Before that, `scripts/scene-hint.mjs` puts the name of the scene chunk into the inline script of `app/scene-hint.ts`, which loads that chunk early for visitors who will get the scene. After a change that loads a new kind of resource, serve the build with the `ripdpi-site-worker` preview (`wrangler dev`) and check the browser console for CSP violations; `npm run dev` does not send these headers.
- The build and `npm run dev` start with `scripts/release.ts`. It writes `app/generated/release.json` (the facts of the latest app release) and `app/generated/qr.json`; git ignores both. When GitHub does not answer or the hashes do not agree, the release is `null`, and the page has no trust plate. Show a version, size or hash only beside a link to that exact tagged file (`DOWNLOAD_URL` in `app/story/release-data.ts`), never beside a "latest" link. The licence on the plate comes from the release tag, so it can differ from the licence of the source on `main`.
- CI (`.github/workflows/ci.yml`) runs commitlint on PR commits, `npm run check`, `npm test`, `npm audit` and a Wrangler dry run. A push to `main` deploys `build/client/` with `wrangler deploy` (config in `wrangler.jsonc`); the `production` environment needs the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets. Lint workflow changes with `actionlint` and `zizmor`.

## Skills

Vendored skills in `.claude/skills/` (sources and commits in `.claude/skills/SOURCES.md`). Use `threejs-*` for any scene work, `gsap-*` for animation, `make-interfaces-feel-better` for UI detail, and `geo-*` before launch.

Three more skills carry scripts and opinions of their own. The design rules below override them.

- `ui-ux-pro-max`: use its UX, accessibility and interaction rules for reviews. Do not take its palettes, fonts or styles.
- `pixel2motion`: use it to animate the app mark (`public/favicon.svg`). Play the result with GSAP.
- `line-art-animation`: use it for 2D SVG drawings of the story, for example on the no-WebGL page. Draw with the night tokens, not ink on paper, and drive the motion with GSAP, not with the skill's `lib/motion.ts` loop.

For a new shader effect, copy the WebGL2 source of one component from https://github.com/DavidHDev/canvas-ui (MIT with Commons Clause: use in the site is permitted, redistribution of the components is not). Take the colours from the CSS tokens and load the component through `React.lazy`.

## Design rules

- Tokens in `app/styles/tokens.css` come from the RIPDPI app's Kotlin theme (`app/src/main/kotlin/com/poyka/ripdpi/ui/theme`). Change them only to follow the app. Do not copy from the app's `docs/design/rds/colors_and_type.css`: it has drifted from Kotlin.
- The story retells the app's onboarding scenes (RIPDPI `app/.../ui/screens/onboarding/scenes/`) as one 3D landscape: the ghost of the app icon, the R.I.P. DPI tombstone, the wall with its scanner, the checkpoint, the posts with lamps, the tunnel, the barriers, the crate, the night. Read the matching Kotlin scene before changing a station.
- The whole story plays at night, lit like a film set: moonlight with shadows from the sky dome's moon, a dim fill, and coloured light only from the cyan signal (live connection) and the danger red (scanner, failures). Surfaces take the night tones of the app's `SceneColors` (`ScenePen.kt`). Do not add other hues. The site uses the dark theme only (`color-scheme: dark`).
- At the end of the `connect` chapter the camera rides the tunnel through the wall (`app/scene/ride.ts`, and `app/scene/Bore.tsx` for what only the ride sees). The path is a function of the story position. Reduced motion, and a jump over chapters, keep the side-on camera. Props near the tunnel must also look correct from the inside.
- Captions stand in the 3D landscape behind the props (`app/scene/Captions.tsx`), framed by the per-chapter shots in `app/scene/shots.ts`. The HTML headings stay for screen readers, search and the no-WebGL page.
- Every animation must stop under `prefers-reduced-motion: reduce`, and the page must work with no WebGL and no JavaScript. The pause button stops all motion that starts by itself, so add a new looping tween to `loops` in `app/routes/home.tsx`, and use the `animate` value in the scene. A visitor who saves data gets the line drawings, not the scene. Use the hooks in `app/lib/environment.ts`; their prerender values are the safe ones (no WebGL, reduced motion).
- `app/scene/warmup.ts` builds the shader programs of the whole scene in idle moments after the first frame, so that the first scroll links none (`tests/warmup.spec.ts`). A material that changes `transparent` while it runs needs `userData.fades`. An instanced mesh with colours needs its first colour when it mounts.
- Scene colours come from the CSS tokens through `resolveCssColor`, not from hex values in TypeScript.

## Content rules

- The relay service is invite-only. Never publish provider names, regions, node roles, hostnames, IPs, the subscription token scheme, or a link to the deploy repository.
- The main call to action is the app download.
