import { CHECKSUMS_URL, RELEASES_URL, REPO_URL, UNIVERSAL_APK_URL } from "./chapters";
import { EXTRAS, FAQ, FEATURES, INSTALL, STEPS, TRUST } from "./content";
import { PhoneCode, TrustPlate } from "./Release";
import { DOWNLOAD_URL, RELEASE } from "./release-data";

const SECTION = "mx-auto w-full max-w-(--content-max) border-t border-current/15 px-(--gutter) py-[clamp(4rem,10vw,8rem)]";
const TITLE = "text-[clamp(2.25rem,5vw,4.5rem)] leading-[0.95] font-semibold tracking-[-0.04em] text-balance";
const SUBTITLE = "text-xl leading-tight font-semibold tracking-[-0.02em]";
// A tall box round one line of text, so a finger finds it.
const LINK = "inline-flex min-h-11 items-center underline decoration-current/40 underline-offset-4 hover:decoration-current";
const BODY = "mt-3 max-w-[46ch] font-mono text-[0.9375rem] leading-relaxed text-pretty opacity-80";

/** The plain page under the story: what the app does, how, the common questions, and the download once more. */
export function Details() {
  return (
    <div data-details className="relative bg-night text-night-light">
      <section id="features" aria-labelledby="features-title" className={SECTION}>
        <h2 id="features-title" className={TITLE}>
          What it does
        </h2>
        <ul className="mt-12 grid gap-x-8 gap-y-14 md:grid-cols-3">
          {FEATURES.map((f) => (
            <li key={f.id}>
              {/* The app's own screen, in its light theme: a lit window in the night. */}
              <img
                src={f.image}
                alt={f.alt}
                width={600}
                height={1000}
                loading="lazy"
                decoding="async"
                className="w-full max-w-88 rounded-control outline outline-1 -outline-offset-1 outline-black/10"
              />
              <h3 className={`mt-6 ${SUBTITLE}`}>{f.title}</h3>
              <p className={BODY}>{f.text}</p>
            </li>
          ))}
        </ul>
        <ul className="mt-16 grid gap-8 md:grid-cols-3">
          {EXTRAS.map((e) => (
            <li key={e.title} className="border-l border-current/35 pl-4">
              <h3 className="font-mono text-sm font-medium tracking-[0.08em] uppercase">{e.title}</h3>
              <p className={BODY}>{e.text}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="how-title" className={SECTION}>
        <h2 id="how-title" className={TITLE}>
          How it works
        </h2>
        <ol className="mt-12 grid gap-10 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <span className="font-mono text-sm text-signal-night tabular-nums">0{i + 1}</span>
              <h3 className={`mt-3 ${SUBTITLE}`}>{s.title}</h3>
              <p className={BODY}>{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section id="questions" aria-labelledby="faq-title" className={SECTION}>
        <h2 id="faq-title" className={TITLE}>
          Questions
        </h2>
        <dl className="mt-12 grid gap-x-12 gap-y-10 md:grid-cols-2">
          {FAQ.map((item) => (
            <div key={item.q}>
              <dt className={SUBTITLE}>{item.q}</dt>
              <dd className={`${BODY} ml-0`}>{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="get-title" className={`${SECTION} flex flex-col items-start gap-8`}>
        <h2 id="get-title" className={TITLE}>
          Get RIPDPI
        </h2>
        <div className="flex w-full flex-wrap items-start gap-x-16 gap-y-8">
        <div className="flex max-w-full flex-col items-start gap-8 max-sm:w-full">
        <a
          href={DOWNLOAD_URL}
          className="group/cta flex items-center gap-5 bg-signal-night py-5 pr-7 pl-8 font-mono text-base font-medium tracking-wide text-night uppercase transition-[filter,scale] duration-(--duration-quick) ease-(--ease-standard) hover:brightness-110 active:scale-[0.96] sm:text-lg"
        >
          Download for Android
          <span aria-hidden="true" className="transition-transform duration-(--duration-quick) group-hover/cta:translate-y-0.5">
            ↓
          </span>
        </a>
        <TrustPlate />
        </div>
        <PhoneCode />
        </div>
        {/* These follow the newest release, which can be newer than the file above. */}
        <p className="flex flex-wrap items-center gap-x-8 font-mono text-sm">
          <span className="opacity-70">Newest release:</span>
          <a href={UNIVERSAL_APK_URL} className={LINK}>
            Universal build
          </a>
          <a href={CHECKSUMS_URL} className={LINK}>
            SHA256SUMS
          </a>
          <a href={RELEASES_URL} className={LINK}>
            All builds
          </a>
        </p>
        <ol className="mt-4 grid gap-10 md:grid-cols-3">
          {INSTALL.map((s, i) => (
            <li key={s.title}>
              <span className="font-mono text-sm text-signal-night tabular-nums">0{i + 1}</span>
              <h3 className={`mt-3 ${SUBTITLE}`}>{s.title}</h3>
              <p className={BODY}>{s.text}</p>
            </li>
          ))}
        </ol>
        <ul className="mt-4 grid gap-8 md:grid-cols-3">
          {TRUST.map((t) => (
            <li key={t.title} className="border-l border-current/35 pl-4">
              <h3 className="font-mono text-sm font-medium tracking-[0.08em] uppercase">{t.title}</h3>
              <p className={BODY}>{t.text}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function Footer() {
  return (
      <footer className="relative mx-auto flex w-full max-w-(--content-max) flex-wrap items-center gap-x-8 border-t border-current/15 px-(--gutter) py-8 font-mono text-sm">
        <span className="opacity-70">{["RIPDPI", "Android 8.1+", RELEASE?.license && `${RELEASE.tag} under ${RELEASE.license}`].filter(Boolean).join(" · ")}</span>
        <a href={REPO_URL} className={LINK}>
          Source code
        </a>
        <a href={RELEASES_URL} className={LINK}>
          Releases
        </a>
      </footer>
  );
}
