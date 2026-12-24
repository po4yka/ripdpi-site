import { useEffect, useRef, useState } from "react";

import { useHydrated } from "~/lib/environment";
import { REPO_URL } from "./chapters";
import { QR, RELEASE, type Release } from "./release-data";

const LINK = "underline decoration-current/40 underline-offset-4 hover:decoration-current";
// Cut stone at night: a lit upper edge, a dark lower one.
const PLATE =
  "rounded-control bg-surface-high font-mono text-sm shadow-[inset_0_1px_0_color-mix(in_srgb,var(--night-light)_28%,transparent),inset_0_-2px_0_var(--night)]";

const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });
// Megabytes of 1000 × 1000 bytes, as Android counts them.
const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;

/** The hash in short form with a button that copies all of it. Without JavaScript, or a clipboard, the full value. */
function Hash({ value }: { value: string }) {
  const hydrated = useHydrated();
  const [result, setResult] = useState<"copied" | "failed" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    clearTimeout(timer.current);
    try {
      await navigator.clipboard.writeText(value);
      setResult("copied");
      timer.current = setTimeout(() => setResult(null), 2500);
    } catch {
      // It stays: the reader now has to select the value by hand.
      setResult("failed");
    }
  };

  const short = hydrated && result !== "failed";
  return (
    <span className="flex flex-wrap items-center gap-x-1">
      <code data-hash className="break-all">
        {short ? `${value.slice(0, 8)}…${value.slice(-8)}` : value}
      </code>
      {hydrated && (
        <button
          type="button"
          onClick={copy}
          aria-label="Copy the full SHA-256"
          className="min-h-11 min-w-15 cursor-pointer px-1 text-left text-signal-night underline decoration-current/40 underline-offset-4 hover:decoration-current"
        >
          {result === "copied" ? "Copied" : "Copy"}
        </button>
      )}
      <span role="status" className="sr-only">
        {result === "copied" && "Full SHA-256 copied"}
        {result === "failed" && "Could not copy. The full SHA-256 is now on the page."}
      </span>
    </span>
  );
}

function SourceLink({ release }: { release: Release }) {
  return (
    <a href={`${REPO_URL}/tree/${release.tag}`} className={LINK}>
      Source at {release.tag}
    </a>
  );
}

function LicenseLink({ release }: { release: Release }) {
  return (
    <a href={`${REPO_URL}/blob/${release.tag}/LICENSE`} className={LINK}>
      {release.license ?? "Licence text"}
    </a>
  );
}

/** What the download button beside it gives: only facts of that exact file, or nothing. */
export function TrustPlate() {
  if (!RELEASE) return null;
  const rows = [
    ["Version", RELEASE.tag],
    ["Published", <time dateTime={RELEASE.published}>{date.format(new Date(RELEASE.published))}</time>],
    ["Size", megabytes(RELEASE.size)],
    ["SHA-256", <Hash value={RELEASE.sha256} />],
    // Of this tag too: the list of a newer release would not match the file.
    [
      "All hashes",
      <a href={`${REPO_URL}/releases/download/${RELEASE.tag}/SHA256SUMS`} className={LINK}>
        SHA256SUMS of {RELEASE.tag}
      </a>,
    ],
    ["Source", <SourceLink release={RELEASE} />],
    ["Licence", <LicenseLink release={RELEASE} />],
  ] as const;
  return (
    <dl data-trust-plate aria-label="About this file" className={`${PLATE} grid w-full max-w-120 grid-cols-[auto_1fr] items-center gap-x-4 px-5 py-4 sm:gap-x-6 sm:px-8`}>
      {rows.map(([name, fact]) => (
        <div key={name} className="col-span-2 grid min-h-11 grid-cols-subgrid items-center border-current/10 not-last:border-b">
          <dt className="opacity-70">{name}</dt>
          <dd className="tabular-nums">{fact}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The plate in short form, for the last chapter of the story. A very low screen has no room for it. */
export function ReleaseLine() {
  if (!RELEASE) return null;
  return (
    <div data-release-line className={`${PLATE} px-5 pt-3 pb-1 max-[389px]:mr-8 max-[389px]:px-3 max-[389px]:pt-2 max-[389px]:text-xs [@media(max-height:500px)]:hidden`}>
      <p className="tabular-nums">
        {RELEASE.tag} · {date.format(new Date(RELEASE.published))} · {megabytes(RELEASE.size)}
      </p>
      <div className="flex flex-wrap items-center gap-x-3">
        <span className="opacity-70">SHA-256</span>
        <Hash value={RELEASE.sha256} />
      </div>
    </div>
  );
}

/** For a reader at a computer. CSS alone decides, by pointer and width; the download link never goes away. */
export function PhoneCode({ className = "" }: { className?: string }) {
  if (!QR) return null;
  return (
    <figure
      data-phone-code
      className={`hidden w-40 flex-col gap-3 font-mono text-sm [@media(pointer:fine)_and_(min-width:1024px)]:flex ${className}`}
    >
      {/* Dark on light, with the quiet zone in the drawing: many scanners do not read an inverted code. */}
      <svg
        viewBox={`0 0 ${QR.size} ${QR.size}`}
        role="img"
        aria-label="QR code for ripdpi.dev/#get"
        shapeRendering="crispEdges"
        className="w-full rounded-control bg-night-light fill-night forced-color-adjust-none"
      >
        <path d={QR.path} />
      </svg>
      <figcaption className="text-balance">Scan it with your phone</figcaption>
    </figure>
  );
}
