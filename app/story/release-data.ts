import { APK_URL } from "./chapters";

/** One published APK and the facts about that exact file. scripts/release.ts writes it at build time. */
export interface Release {
  tag: string;
  /** ISO 8601, as GitHub gives it. */
  published: string;
  /** The APK of this tag, not of "latest": the size and the hash are true for this file only. */
  apkUrl: string;
  /** In bytes. */
  size: number;
  sha256: string;
  /** The licence in the source at this tag, or null when the script does not know the text. */
  license: string | null;
}

/** A QR code as one SVG path, in modules, quiet zone included. */
export interface QrCode {
  size: number;
  path: string;
}

// A glob, not an import: the files are not in git, and the page must also build without them.
const files = import.meta.glob("../generated/*.json", { eager: true, import: "default" });

/** Null when the build could not read or verify the release. Then the page shows no facts, only the link to the latest file. */
export const RELEASE = (files["../generated/release.json"] ?? null) as Release | null;
export const QR = (files["../generated/qr.json"] ?? null) as QrCode | null;

/** The file that stands beside the plate: the one the plate describes, or the latest one when there is no plate. */
export const DOWNLOAD_URL = RELEASE?.apkUrl ?? APK_URL;
