// The words of the sections under the story. Every statement here comes from the app's README; change it there first.

export const FEATURES = [
  {
    id: "diagnostics",
    title: "Find where the path fails",
    text: "Scans run probes against your network and the sites you name, and show what fails and where.",
    image: "/screens/diagnostics.webp",
    alt: "The Diagnostics screen of RIPDPI: the results of a scan, with a DNS lookup of google.com marked for review.",
  },
  {
    id: "connection",
    title: "Fix it on the device",
    text: "VPN mode routes the device's traffic through a local bridge on the phone. Proxy mode gives a SOCKS5 proxy on localhost. Packet strategies are applied on the device, and the core path needs no root.",
    image: "/screens/status.webp",
    alt: "The Status screen of RIPDPI: connected through the local VPN with the packet split strategy.",
  },
  {
    id: "dns",
    title: "Seal the names",
    text: "Encrypted DNS over DoH, DoT, DNSCrypt or DoQ, with the built-in resolvers or your own endpoint.",
    image: "/screens/dns.webp",
    alt: "The DNS settings screen of RIPDPI: Cloudflare over DNS-over-HTTPS is the active resolver.",
  },
] as const;

export const EXTRAS = [
  { title: "Remembers each network", text: "Verdicts are kept for each network and replayed when you reconnect." },
  { title: "Probes new networks", text: "On a network it has not seen, RIPDPI probes for a strategy by itself." },
  { title: "Follows handovers", text: "The policy is evaluated again when you move between Wi-Fi, cellular and roaming." },
] as const;

export const STEPS = [
  { title: "Measure", text: "RIPDPI measures why a target fails or degrades on your network." },
  { title: "Apply", text: "It applies configurable packet strategies on the device, through a local VPN or a local proxy." },
  { title: "Relay, if you need one", text: "It can connect through relay servers you control. Our own relays are invite-only." },
] as const;

// From the install skill (app/agents/install-ripdpi.md).
export const INSTALL = [
  { title: "Download", text: "The arm64 build is for almost all phones from 2017 on. If it does not install, use the universal build." },
  { title: "Check it, if you like", text: "Compare the SHA-256 hash of the APK with its line in the SHA256SUMS file of the release. Do not install it if they differ." },
  { title: "Allow the install", text: "Open the APK. When Android asks, allow your browser or file manager to install unknown apps." },
] as const;

// What a careful reader wants to know before the install.
export const TRUST = [
  {
    title: "Why Android warns you",
    text: "Android asks before it installs an app from a browser or a file manager. This APK comes from GitHub Releases, not from Google Play, so you see that warning.",
  },
  {
    title: "Why it asks for a VPN",
    text: "VPN permission is how Android lets an app route the traffic of the device. RIPDPI uses it for a local bridge on the phone.",
  },
  {
    title: "What it records",
    text: "Normal operation does not capture packets, keep traffic payloads or record TLS secrets. It does keep operational metadata for diagnostics, such as network snapshots, route decisions and scan results.",
  },
] as const;

export const FAQ = [
  {
    q: "Does RIPDPI need root?",
    a: "No. The core path needs no root. On a rooted device, an optional helper unlocks raw-socket operations.",
  },
  { q: "Which Android versions does it support?", a: "Android 8.1 and later." },
  {
    q: "Is RIPDPI a VPN service?",
    a: "No. VPN mode uses Android's VpnService to route traffic through a local bridge on the device. A relay is optional, and it is one you control.",
  },
  {
    q: "Does it record my traffic?",
    a: "Normal operation does not capture packets, keep traffic payloads or record TLS secrets. The app keeps operational metadata for diagnostics, such as network snapshots, resolver status, route decisions and scan results. Packet capture is a separate tool that you must turn on. With a relay, privacy depends on the relay you configure.",
  },
  {
    q: "What is the licence?",
    a: "Releases up to v0.2.1 are under BSD-3-Clause. The source code after them is dual-licensed: AGPL-3.0-only, or a commercial licence from the author. It is on GitHub.",
  },
  { q: "Is it stable?", a: "RIPDPI is in active development, and breaking changes are possible." },
  { q: "Can I use your relays?", a: "Our relay service is invite-only." },
] as const;
