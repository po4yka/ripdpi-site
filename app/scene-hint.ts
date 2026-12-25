declare global {
  interface Window {
    /** What the inline script found out about WebGL2, so that `environment.ts` does not make a second context. */
    __webgl2?: boolean;
  }
}

/**
 * An inline script for the head. The scene is a lazy import, so without a hint the browser finds its file only after
 * hydration. A visitor who saves data, or has no WebGL2 or no JavaScript, does not get the scene and must not load it,
 * so this cannot be a plain link in the HTML. The priority is low: the page itself comes first.
 *
 * `scripts/scene-hint.mjs` puts the names of the files in place of the placeholder after the build. In development the
 * placeholder stays, and there is no hint.
 */
export const SCENE_HINT = `(() => {
  const files = "__SCENE_FILES__".split(" ").filter((f) => f[0] === "/");
  if (!files.length || navigator.connection?.saveData === true) return;
  let gl = null;
  try {
    gl = document.createElement("canvas").getContext("webgl2");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {}
  window.__webgl2 = !!gl;
  if (!gl) return;
  for (const href of files) document.head.append(Object.assign(document.createElement("link"), { rel: "modulepreload", fetchPriority: "low", href }));
})();`;
