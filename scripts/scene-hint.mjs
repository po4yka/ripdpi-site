// Writes the files of the 3D scene into the inline script of the prerendered pages (`app/scene-hint.ts`), which asks
// for them early. Their names have a content hash, so they are known only after the build. Runs before csp-hashes.mjs.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const dir = "build/client";
const placeholder = "__SCENE_FILES__";
const chunks = readdirSync(`${dir}/assets`).filter((name) => /^StoryScene-.*\.js$/.test(name));
if (chunks.length !== 1) throw new Error(`scene-hint: ${chunks.length} scene chunks in ${dir}/assets, expected 1`);

const code = readFileSync(`${dir}/assets/${chunks[0]}`, "utf8");
const files = [chunks[0], ...[...code.matchAll(/(?:from|import)\s*["']\.\/([^"']+\.js)["']/g)].map((m) => m[1])].map((name) => `/assets/${name}`);

let pages = 0;
for (const file of readdirSync(dir).filter((name) => name.endsWith(".html"))) {
  const html = readFileSync(`${dir}/${file}`, "utf8");
  if (!html.includes(placeholder)) continue;
  // The page already asks for the files that it shares with the scene.
  const missing = files.filter((url) => !html.includes(`href="${url}"`));
  writeFileSync(`${dir}/${file}`, html.replaceAll(placeholder, missing.join(" ")));
  pages++;
}
if (pages === 0) throw new Error(`scene-hint: no page has the placeholder ${placeholder}`);
console.log(`scene-hint: ${chunks[0]} written to ${pages} pages`);
