/**
 * The story as line drawings, one for each chapter after the first, for pages without WebGL and without JavaScript.
 * They retell the stations of the 3D landscape in thin lines on the night: shapes are filled with the night so that
 * they hide what stands behind them, and the signal and the danger colours are the only hues (`.story-drawing` in
 * app.css). GSAP moves the parts marked `data-bob` and `data-sweep`.
 */

import { SHEET, SHEET_HALF_WIDTH, SHEET_HEM } from "./ghost";

const W = 480;
const GROUND = 250;
/** The ghost's sheet as an SVG path, 28 wide, with the line of its hem at y = 0. */
const SHEET_PATH = `${SHEET.map(
  ([command, ...n]) => command + n.map((v, i) => (((i % 2 ? v - SHEET_HEM : v) * 14) / SHEET_HALF_WIDTH).toFixed(1)).join(" "),
).join("")}Z`;

/** The fence behind every station, and tufts of dry grass on the ground, as in the 3D landscape. */
const FENCE = `${Array.from({ length: 39 }, (_, i) => `M${12 + i * 12} ${GROUND}v${i % 5 ? -20 : -25}`).join("")}M8 ${GROUND - 6}H${W - 8}M8 ${GROUND - 16}H${W - 8}`;
const TUFTS = [26, 104, 178, 292, 366, 456].map((x) => `M${x} ${GROUND}l-4-8M${x + 1} ${GROUND}l1-11M${x + 2} ${GROUND}l5-7`).join("");

function Ground() {
  return (
    <>
      <path d={FENCE} strokeWidth={1.2} opacity={0.22} />
      <path d={TUFTS} strokeWidth={1.2} opacity={0.5} />
      <path d={`M8 ${GROUND + 2}Q${W / 2} ${GROUND - 4} ${W - 8} ${GROUND + 2}`} opacity={0.45} />
    </>
  );
}

/** The ghost of the app icon: a sheet with a wavy hem and two tall eyes. Its hem sits at (x, y). */
function Ghost({ x, y, s = 1, outline = false }: { x: number; y: number; s?: number; outline?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`}>
      <g data-bob>
        <path d={SHEET_PATH} strokeDasharray={outline ? "3 4" : undefined} fill={outline ? "none" : undefined} />
        <ellipse className="ink" cx={-5.7} cy={-24} rx={1.7} ry={4} />
        <ellipse className="ink" cx={5.7} cy={-24} rx={1.7} ry={4} />
      </g>
    </g>
  );
}

/** A brick wall standing on the ground. */
function Wall({ x, top, w = 50 }: { x: number; top: number; w?: number }) {
  const rows = Math.floor((GROUND - top) / 20);
  let lines = "";
  for (let r = 1; r <= rows; r++) {
    const y = top + r * 20;
    if (r < rows) lines += `M${x} ${y}h${w}`;
    const shift = r % 2 ? w / 2 : w / 4;
    lines += `M${x + shift} ${y - 20}v20`;
    if (!(r % 2)) lines += `M${x + shift + w / 2} ${y - 20}v20`;
  }
  return (
    <g>
      <rect x={x} y={top} width={w} height={GROUND - top} rx={2} />
      <path d={lines} opacity={0.6} />
    </g>
  );
}

/** The open internet: a globe on a stand. */
function Globe({ x, r = 28 }: { x: number; r?: number }) {
  const y = GROUND - 22 - r;
  return (
    <g>
      <path d={`M${x} ${y + r}V${GROUND}M${x - 14} ${GROUND}h28`} />
      <circle cx={x} cy={y} r={r} />
      <ellipse cx={x} cy={y} rx={r * 0.45} ry={r} fill="none" opacity={0.6} />
      <path d={`M${x - r} ${y}h${2 * r}M${x - r * 0.87} ${y - r / 2}h${r * 1.74}M${x - r * 0.87} ${y + r / 2}h${r * 1.74}`} opacity={0.6} />
    </g>
  );
}

/** The device: a phone standing on the ground. Children sit on its screen, around (0, 0) at its middle. */
function Phone({ x, w = 44, h = 84, children }: { x: number; w?: number; h?: number; children?: React.ReactNode }) {
  return (
    <g transform={`translate(${x} ${GROUND - h / 2})`}>
      <rect x={-w / 2} y={-h / 2} width={w} height={h} rx={7} />
      {children}
    </g>
  );
}

function WallDrawing() {
  return (
    <>
      <Ground />
      {[
        [44, 150],
        [74, 128],
        [70, 176],
      ].map(([x, y]) => (
        <rect key={`${x}`} x={x} y={y} width={20} height={20} rx={5} opacity={0.7} />
      ))}
      <rect x={120} y={GROUND - 13} width={12} height={12} />
      <rect x={152} y={GROUND - 13} width={12} height={12} />
      {/* The scanner's beam sweeps the ground in front of the wall; the packet it caught turns red. */}
      <path data-sweep className="danger beam" d="M214 82L156 250h52Z" />
      <rect className="danger" x={188} y={GROUND - 13} width={12} height={12} />
      <Wall x={220} top={90} />
      <circle className="danger lit" cx={214} cy={82} r={6} />
      <Ghost x={245} y={176} outline />
      <Ghost x={330} y={160} s={1.2} />
      <Globe x={420} />
    </>
  );
}

function CheckpointDrawing() {
  return (
    <>
      <Ground />
      <path d="M190 250V112M290 250V112M176 112h128" />
      <rect x={160} y={62} width={160} height={40} rx={2} />
      <text x={240} y={88} textAnchor="middle">
        #%&amp;*@!?$#%&amp;
      </text>
      {/* The censor's stamp is down: it went through the ghost and marked only the ground. */}
      <path className="danger" d="M240 112V232" />
      <rect className="danger lit" x={220} y={232} width={40} height={14} rx={2} />
      <Ghost x={240} y={246} s={1.5} outline />
      <Ghost x={382} y={236} s={1.5} />
    </>
  );
}

function TroubleDrawing() {
  const posts = [120, 190, 260, 330, 400];
  return (
    <>
      <Ground />
      <Phone x={50}>
        <circle className="danger lit" r={6} />
      </Phone>
      {/* The line carries the signal as far as the break. */}
      <path className="signal" d="M72 196Q98 204 120 178M120 178Q155 198 190 178M190 178Q225 198 260 178M260 178Q274 196 284 228" />
      <path d="M330 178Q316 196 306 228M330 178Q365 198 400 178M400 178Q436 196 472 186" />
      {posts.map((x, i) => (
        <g key={x}>
          <path d={`M${x} ${GROUND}V182`} />
          <circle className={i < 3 ? "signal lit" : i === 3 ? "danger lit" : undefined} cx={x} cy={175} r={7} />
        </g>
      ))}
      <Ghost x={300} y={142} />
      <circle cx={322} cy={150} r={9} fill="none" />
      <path d="M316 157l-7 8" />
    </>
  );
}

function ConnectDrawing() {
  const arc = "M62 150C110 54 200 62 246 86S372 110 420 172";
  return (
    <>
      <Ground />
      <Phone x={62} w={56} h={100}>
        <circle className="signal" r={13} cy={-8} fill="none" strokeWidth={4} />
        <path className="signal" d="M-12 26h24" />
      </Phone>
      <Wall x={222} top={110} w={48} />
      {/* The tunnel goes from the device through the wall to the open internet. */}
      <path className="signal tunnel" d={arc} />
      <path className="signal" d={arc} fill="none" />
      <Ghost x={140} y={96} s={0.7} />
      <Ghost x={246} y={98} s={0.7} outline />
      <Ghost x={345} y={124} s={0.7} />
      <Globe x={420} />
    </>
  );
}

/** A packet with a name, or a part of one, from its left edge and its middle. */
function Packet({ x, y, w, name, refused = false }: { x: number; y: number; w: number; name: string; refused?: boolean }) {
  return (
    <g>
      <rect className={refused ? "danger" : undefined} x={x} y={y - 13} width={w} height={26} rx={2} />
      <text x={x + w / 2} y={y + 5} textAnchor="middle" style={{ letterSpacing: 0 }}>
        {name}
      </text>
    </g>
  );
}

function BarrierDrawing() {
  return (
    <>
      <Ground />
      {/* The whole name is refused. It splits, and no barrier finds it in the halves. */}
      <Packet x={22} y={142} w={108} name="EXAMPLE.ORG" refused />
      <path className="danger" d="M142 136l12 12M154 136l-12 12" />
      <path d="M40 162l-6 22M100 162l6 22" strokeDasharray="3 4" opacity={0.6} />
      <Packet x={8} y={206} w={46} name="EXAM" />
      <Packet x={68} y={206} w={74} name="PLE.ORG" />
      {[160, 204, 248].map((x) => (
        <g key={x}>
          <path d={`M${x} ${GROUND}V186a16 16 0 0 1 32 0V${GROUND}M${x + 7} ${GROUND}V187a9 9 0 0 1 18 0V${GROUND}`} />
          <circle className="signal lit" cx={x + 16} cy={158} r={6} />
        </g>
      ))}
      <Packet x={290} y={206} w={108} name="EXAMPLE.ORG" />
      <Globe x={440} />
    </>
  );
}

function RelayDrawing() {
  return (
    <>
      <Ground />
      {/* The line goes from the device to the relay that stands in its open crate, and on to the open internet. */}
      <path className="signal" d="M111 186Q160 146 208 178M272 178Q326 146 382 200" fill="none" strokeWidth={3} />
      <Phone x={76} w={70} h={128}>
        <rect x={-24} y={-48} width={24} height={14} rx={2} />
        <path d="M-22-6h20M-22 34h20" />
        {[-41, -6, 34].map((y) => (
          <circle key={y} className="signal lit" cx={20} cy={y} r={4} />
        ))}
        <path d="M-24-26h48M-24 14h48M-24 54h48" opacity={0.45} />
      </Phone>
      <path d="M206 200V128h68v72Z" opacity={0.6} />
      <rect x={210} y={146} width={60} height={62} rx={3} />
      {[156, 174, 192].map((y) => (
        <g key={y}>
          <path d={`M218 ${y}h28`} />
          <circle className="signal lit" cx={259} cy={y} r={3.5} />
        </g>
      ))}
      <rect x={200} y={206} width={80} height={GROUND - 206} rx={2} />
      <path d="M220 206v44M260 206v44" />
      <Ghost x={160} y={160} s={0.6} />
      <Globe x={410} />
      <Ghost x={326} y={246} s={1.2} />
    </>
  );
}

function NightDrawing({ phone = true }: { phone?: boolean }) {
  return (
    <>
      <Ground />
      <path d="M404 34A28 28 0 1 0 430 82A22 22 0 1 1 404 34Z" />
      {[
        [60, 50],
        [130, 28],
        [210, 64],
        [300, 36],
        [352, 92],
        [460, 120],
      ].map(([x, y]) => (
        <circle key={`${x}`} className="ink" cx={x} cy={y} r={1.2} />
      ))}
      {phone && (
        <>
          <Phone x={56}>
            <path className="signal" d="M-9 0h18" />
          </Phone>
          <text x={84} y={150} fontSize={12}>
            z
          </text>
          <text x={94} y={134} fontSize={15}>
            z
          </text>
        </>
      )}
      <path d="M306 250V158A42 42 0 0 1 390 158V250ZM294 250h108" />
      <path d="M352 118l-8 22 10 10-6 18" opacity={0.6} />
      <text x={348} y={206} textAnchor="middle" fontSize={15}>
        R.I.P.
      </text>
      <Ghost x={196} y={244} s={1.7} />
      {/* The lantern the ghost carries is the signal: it stays lit all night. */}
      <g data-bob>
        <path d="M222 196l22-12v8" />
        <circle className="signal glow" cx={244} cy={200} r={22} />
        <rect className="signal lit" x={238} y={192} width={12} height={16} rx={2} />
      </g>
    </>
  );
}

/** The width of the threshold, more than a wide screen shows, and its middle. */
const WAY = 2560;
const MID = WAY / 2;
const RAILS = [1, 2].map((k) => k * 22 + 140);
/** The fence of the graveyard on both sides of its gate, and grass at its foot. */
const WAY_FENCE = [
  [0, MID - 74],
  [MID + 74, WAY],
].map(([from, to]) => {
  const pales = Array.from({ length: Math.floor((to! - from!) / 16) }, (_, i) => `M${from! + 8 + i * 16} 200v${i % 5 ? -46 : -54}`).join("");
  return `${pales}${RAILS.map((y) => `M${from} ${y}H${to}`).join("")}`;
}).join("");
const WAY_GRASS = Array.from({ length: 40 }, (_, i) => MID + (i - 19.5) * 64 + ((i * 37) % 23)).map((x) => `M${x} 200l-4-8M${x + 1} 200l1-11M${x + 2} 200l5-7`).join("");

/**
 * The way out of the story, at the head of the plain page: the gate of the graveyard stands open, and the live cable
 * of the scene runs in from the left, turns at the gate and goes down into the page. The scroll draws the cable
 * (`data-cable`); without JavaScript it is whole.
 */
export function Threshold() {
  return (
    <svg className="threshold" viewBox={`0 0 ${WAY} 230`} preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <path d={WAY_FENCE} strokeWidth={1.2} opacity={0.3} />
      {/* Two graves inside the fence. */}
      <path d={`M${MID - 330} 200v-54a24 24 0 0 1 48 0v54ZM${MID + 262} 200v-42a21 21 0 0 1 42 0v42Z`} />
      <path d={`M${MID - 318} 152h24M${MID - 314} 162h16M${MID + 274} 164h18`} opacity={0.6} />
      <path d={WAY_GRASS} strokeWidth={1.2} opacity={0.5} />
      <path d={`M0 200H${WAY}`} opacity={0.45} />
      {/* The gate: two pillars with lamps, and its leaves, open to the page. */}
      {[-1, 1].map((side) => (
        <g key={side} transform={`translate(${MID} 0) scale(${side} 1)`}>
          <path d="M50 200V116l-24 12v80ZM42 120v83M34 124v81M26 146l24-9" opacity={0.7} strokeWidth={1.4} />
          <rect x={50} y={104} width={24} height={96} rx={2} />
          <path d="M46 104h32M50 128h24M50 152h24M50 176h24M62 104v24M56 128v24M68 152v24" opacity={0.6} strokeWidth={1.4} />
          <path d="M62 104v-6" />
          <circle className="signal glow" cx={62} cy={90} r={18} />
          <circle className="signal lit" cx={62} cy={90} r={6} />
        </g>
      ))}
      <Ghost x={MID + 122} y={194} s={1.4} />
      <path data-cable className="signal" pathLength={1} strokeWidth={3} fill="none" d={`M0 208H${MID - 14}Q${MID} 208 ${MID} 222V230`} />
    </svg>
  );
}

const DRAWINGS: Record<string, () => React.ReactNode> = {
  wall: WallDrawing,
  checkpoint: CheckpointDrawing,
  trouble: TroubleDrawing,
  connect: ConnectDrawing,
  barrier: BarrierDrawing,
  relay: RelayDrawing,
  night: () => <NightDrawing />,
  // The last chapter stands at the same place as the night watch. The download button takes the phone's corner.
  get: () => <NightDrawing phone={false} />,
};

export function Drawing({ id }: { id: string }) {
  const Scene = DRAWINGS[id];
  if (!Scene) return null;
  return (
    <svg className="story-drawing" viewBox={`0 0 ${W} 300`} aria-hidden="true">
      <Scene />
    </svg>
  );
}
