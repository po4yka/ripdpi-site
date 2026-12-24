import { APK_URL } from "./chapters";

/**
 * The main call to action: the APK for almost all phones, of the newest release unless `href` names another. Beside the
 * facts of one release (see Release.tsx) it must give the file of that release. It gets lower where the screen is short.
 */
export function DownloadButton({ href = APK_URL }: { href?: string }) {
  return (
    <a
      href={href}
      className="group/cta flex items-center gap-5 bg-signal-night py-5 pr-7 pl-8 font-mono text-base font-medium tracking-wide whitespace-nowrap text-night uppercase transition-[filter,scale] duration-(--duration-quick) ease-(--ease-standard) hover:brightness-110 active:scale-[0.96] max-[359px]:gap-3 max-[359px]:py-4 max-[359px]:pr-4 max-[359px]:pl-5 max-[359px]:text-sm sm:text-lg short:gap-3 short:px-5 short:py-3 short:text-sm stage:short:max-[739px]:gap-1.5 stage:short:max-[739px]:px-3 stage:short:max-[739px]:text-xs"
    >
      Download for Android
      <span aria-hidden="true" className="transition-transform duration-(--duration-quick) group-hover/cta:translate-y-0.5">
        ↓
      </span>
    </a>
  );
}
