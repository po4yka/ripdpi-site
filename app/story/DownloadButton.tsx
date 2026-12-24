import { APK_URL } from "./chapters";

/** The main call to action: the APK for almost all phones. It gets lower where the screen is short. */
export function DownloadButton() {
  return (
    <a
      href={APK_URL}
      className="group/cta flex items-center gap-5 bg-signal-night py-5 pr-7 pl-8 font-mono text-base font-medium tracking-wide whitespace-nowrap text-night uppercase transition-[filter,scale] duration-(--duration-quick) ease-(--ease-standard) hover:brightness-110 active:scale-[0.96] max-[359px]:gap-3 max-[359px]:py-4 max-[359px]:pr-4 max-[359px]:pl-5 max-[359px]:text-sm sm:text-lg short:gap-3 short:px-5 short:py-3 short:text-sm"
    >
      Download for Android
      <span aria-hidden="true" className="transition-transform duration-(--duration-quick) group-hover/cta:translate-y-0.5">
        ↓
      </span>
    </a>
  );
}
