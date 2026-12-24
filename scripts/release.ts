// Writes the facts of the current app release and the QR code to app/generated/, before the build.
// The page shows a hash only for the exact tagged file it links to. When GitHub does not answer, or two sources do
// not agree, the release is null: the build goes on, and the page has no plate and links to the latest file.
import { mkdirSync, writeFileSync } from "node:fs";

import qrcode from "qrcode-generator";

import type { QrCode, Release } from "../app/story/release-data";

const REPO = "po4yka/RIPDPI";
const ASSET = "app-github-release-arm64-v8a.apk";
const PHONE_URL = "https://ripdpi.dev/#get";
const OUT = "app/generated";
/** Light modules on each side of the code. The QR standard asks for four. */
const QUIET = 4;

interface GitHubRelease {
  tag_name: string;
  published_at: string;
  assets: { name: string; size: number; digest: string | null; browser_download_url: string }[];
}

/** Reads the latest release and checks it. Throws when any fact is missing or two sources do not agree. */
export async function readRelease(get: typeof fetch = fetch, token = process.env.GITHUB_TOKEN): Promise<Release> {
  // One limit for the whole attempt, so that a slow GitHub delays the build by less than a minute.
  const signal = AbortSignal.timeout(15_000);
  const load = async (url: string, headers: Record<string, string> = {}) => {
    const response = await get(url, { headers, signal }).catch((error: Error & { cause?: { code?: string } }) => {
      throw new Error(`${error.cause?.code ?? error.message} from ${url}`);
    });
    if (!response.ok) throw new Error(`${response.status} from ${url}`);
    return response;
  };

  const api = await load(`https://api.github.com/repos/${REPO}/releases/latest`, {
    Accept: "application/vnd.github+json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  });
  const { tag_name: tag, published_at: published, assets } = (await api.json()) as GitHubRelease;
  if (!/^v\d[\w.-]*$/.test(tag)) throw new Error(`unexpected tag ${tag}`);
  if (Number.isNaN(Date.parse(published))) throw new Error(`unexpected date ${published}`);

  const base = `https://github.com/${REPO}/releases/download/${tag}`;
  const apk = assets.find((asset) => asset.name === ASSET);
  if (!apk || apk.browser_download_url !== `${base}/${ASSET}` || !(apk.size > 0)) throw new Error(`no usable ${ASSET} in ${tag}`);

  const [sums, text] = await Promise.all(
    [`${base}/SHA256SUMS`, `https://raw.githubusercontent.com/${REPO}/${tag}/LICENSE`].map(async (url) => (await load(url)).text()),
  );

  // The author's hash and the one GitHub computed from the uploaded file. A file replaced after the release differs.
  const sha256 = (sums ?? "")
    .split("\n")
    .map((line) => /^([0-9a-f]{64}) [ *](.+)$/.exec(line.trim()))
    .find((match) => match?.[2] === ASSET)?.[1];
  if (!sha256 || apk.digest !== `sha256:${sha256}`) throw new Error(`SHA256SUMS and the asset digest of ${tag} do not agree`);

  // From the tag, because a release keeps the licence it was published under when the project changes its own.
  const license = /GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3/.test(text ?? "")
    ? "AGPL-3.0"
    : /^\s*BSD 3-Clause License/.test(text ?? "")
      ? "BSD-3-Clause"
      : null;

  return { tag, published, apkUrl: apk.browser_download_url, size: apk.size, sha256, license };
}

export function drawQr(text: string): QrCode {
  const code = qrcode(0, "M");
  code.addData(text);
  code.make();
  const count = code.getModuleCount();
  let path = "";
  for (let y = 0; y < count; y++) {
    for (let x = 0; x < count; x++) {
      if (!code.isDark(y, x)) continue;
      const start = x;
      while (x + 1 < count && code.isDark(y, x + 1)) x++;
      const width = x - start + 1;
      path += `M${start + QUIET} ${y + QUIET}h${width}v1h-${width}z`;
    }
  }
  return { size: count + 2 * QUIET, path };
}

if (import.meta.main) {
  let release: Release | null = null;
  for (let attempt = 1; attempt <= 3 && !release; attempt++) {
    try {
      release = await readRelease();
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      // In GitHub Actions this shows on the summary of the run.
      console.warn(`${process.env.GITHUB_ACTIONS ? "::warning::" : ""}release: attempt ${attempt} failed: ${reason}`);
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/release.json`, JSON.stringify(release));
  writeFileSync(`${OUT}/qr.json`, JSON.stringify(drawQr(PHONE_URL)));
  console.log(`release: ${release ? `${release.tag}, ${release.sha256}` : "unknown, the page has no plate"}`);
}
