export interface Chapter {
  id: string;
  /** The giant caption. Keep it to three words or fewer. */
  caption: string;
  /** One short line under the caption, or nothing. */
  note?: string;
  /** The first screen only: what the app is, in one quiet line. With it the note stands larger, over the download. */
  facts?: string;
  /** Where the camera stands in the diorama for this chapter (world x). */
  station: number;
}

// The story follows the app's onboarding scenes (RIPDPI app/.../ui/screens/onboarding/scenes), laid out left to
// right as one landscape. Order matters: the scene reads chapters by index (see app/story/progress.ts).
export const CHAPTERS: readonly Chapter[] = [
  {
    id: "rip",
    caption: "R.I.P. DPI",
    note: "Sites blocked or broken on your network? RIPDPI finds why, and helps fix it on your phone.",
    facts: "Free Android app. Open\u00a0source. No\u00a0root\u00a0needed.",
    station: 0,
  },
  {
    id: "wall",
    caption: "Every packet, scanned.",
    note: "Deep packet inspection stops plain packets at the wall.",
    station: 18,
  },
  { id: "checkpoint", caption: "Names, sealed.", note: "Encrypted DNS. The checkpoint cannot read where you go.", station: 36 },
  { id: "trouble", caption: "Find the break.", note: "Diagnostics show where the path fails.", station: 54 },
  { id: "connect", caption: "One tap.", note: "A local VPN or proxy. Your packets pass as ghosts.", station: 72 },
  { id: "barrier", caption: "Straight through.", note: "It splits and reshapes packets, so the filter finds no match.", station: 90 },
  { id: "relay", caption: "Bring your relay.", note: "Relays you control. Ours are invite-only.", station: 108 },
  { id: "night", caption: "Always on.", note: "Remembers each network. Follows every handover.", station: 134 },
  { id: "get", caption: "Get RIPDPI", station: 134 },
];

export const REPO_URL = "https://github.com/po4yka/RIPDPI";
export const RELEASES_URL = `${REPO_URL}/releases/latest`;
/** The build for almost all phones. The release assets keep their names, so this always gives the latest one. */
export const APK_URL = `${RELEASES_URL}/download/app-github-release-arm64-v8a.apk`;
export const UNIVERSAL_APK_URL = `${RELEASES_URL}/download/app-github-release-universal.apk`;
export const CHECKSUMS_URL = `${RELEASES_URL}/download/SHA256SUMS`;

export const SITE = "https://ripdpi.dev";
export const TITLE = "RIPDPI: network-path toolkit for Android";
export const DESCRIPTION =
  "RIPDPI is a free, open-source Android app that finds why a site does not open on your network and helps fix it on the phone. No root needed.";
