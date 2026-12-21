// The share preview image (1200x630) for one ticket. Left: what the ticket did. Right: the race
// itself, every runner's move over the 60 seconds in finishing order, with the backed runner in
// its colour. Everything on it is read from chain, so a card cannot claim a win that didn't happen.
import { readFile } from "node:fs/promises";
import { ImageResponse } from "@vercel/og";
import type { Bet, RaceResult } from "../client/history.js";
import { TRACKS } from "../client/tracks.js";
import { markSvg } from "../app/src/brand.js";
import { parse, lookupWithRace, sol, mult } from "./_ticket.js";

const LOGO: Record<string, string> = {
  SOL: "sol.png", BTC: "btc.png", ETH: "eth.png", XRP: "xrp.png", SUI: "sui.png", HYPE: "hype.jpg", BONK: "bonk.jpg", WIF: "wif.jpg",
  PEPE: "pepe.jpeg", DOGE: "doge.png", FART: "fartcoin.jpg", PENGU: "pengu.png", JUP: "jup.png", JTO: "jto.png", RAY: "ray.jpg",
  PYTH: "pyth.png", DRIFT: "drift.png", AAPL: "apple.svg", NVDA: "nvidia.svg", TSLA: "tesla.svg",
};
const C = { bg: "#0b0c0b", panel: "#121412", lane: "#1a1d1a", text: "#eceee9", muted: "#959c96", dim: "#5d635e", bar: "#3b403c", up: "#c8f04b", down: "#ff6f61", ink: "#151b06" };
const MARK = `data:image/svg+xml;base64,${btoa(markSvg(C.up, 64))}`;

const font = (f: string) => readFile(new URL(`./_fonts/${f}`, import.meta.url));
const FONTS = Promise.all([font("Geist-400.ttf"), font("Geist-600.ttf"), font("GeistMono-500.ttf"), font("GeistMono-700.ttf")]).then(([a, b, c, d]) => [
  { name: "Geist", data: a, weight: 400 as const, style: "normal" as const },
  { name: "Geist", data: b, weight: 600 as const, style: "normal" as const },
  { name: "Geist Mono", data: c, weight: 500 as const, style: "normal" as const },
  { name: "Geist Mono", data: d, weight: 700 as const, style: "normal" as const },
]);

type Node = { type: string; props: Record<string, unknown> };
type Kid = Node | string | null | false;
const h = (style: Record<string, unknown>, ...children: Kid[]): Node =>
  ({ type: "div", props: { style: { display: "flex", ...style }, children: children.filter((c) => c !== null && c !== false) } });
const img = (src: string, size: number, style: Record<string, unknown> = {}): Node => ({ type: "img", props: { src, width: size, height: size, style } });
const mono = (size: number, weight = 500) => ({ fontFamily: "Geist Mono", fontWeight: weight, fontSize: size });
const ordinal = (n: number) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
const pct = (ppm: number) => `${ppm > 0 ? "+" : ppm < 0 ? "-" : ""}${(Math.abs(ppm) / 10_000).toFixed(3)}%`;

function logo(sym: string, silks: string, color: string, size: number, origin: string): Node {
  const file = LOGO[sym];
  const svg = file?.endsWith(".svg");
  return h({ width: size, height: size, borderRadius: size / 2, background: C.lane, alignItems: "center", justifyContent: "center", overflow: "hidden", flexShrink: 0 },
    file ? img(`${origin}/tokens/${file}`, svg ? Math.round(size * 0.56) : size) : h({ fontSize: size * 0.42, fontWeight: 600, color }, silks));
}

const PHOTO = readFile(new URL("./_img/race.jpg", import.meta.url)).then((b) => `data:image/jpeg;base64,${b.toString("base64")}`);
const GOLD = "#e8c766";

/** Mix a #rrggbb colour toward white (t > 0) or black (t < 0). */
function shade(hex: string, t: number): string {
  const n = parseInt(hex.slice(1), 16), to = t > 0 ? 255 : 0, k = Math.abs(t);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (to - v) * k));
  return `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * A winner's rosette, 210x286, centre (105,100). Satin tails with a gold stripe and swallowtail ends,
 * an outer pleated ring in the runner's colour, an inner pleated gold ring, and a struck-gold medallion
 * whose dark face takes the runner's logo. Pleats alternate light and dark to read as folded fabric.
 */
const ROSETTE = { w: 210, h: 286, cx: 105, cy: 100, face: 37 };
function rosette(color: string): string {
  const { cx, cy } = ROSETTE;
  const P = (r: number, a: number) => `${(cx + Math.cos(a) * r).toFixed(2)} ${(cy + Math.sin(a) * r).toFixed(2)}`;
  const ring = (n: number, rIn: number, rOut: number, dip: number, light: string, dark: string) =>
    Array.from({ length: n }, (_, i) => {
      const a0 = (i / n) * Math.PI * 2 - Math.PI / 2, a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2, am = (a0 + a1) / 2;
      // each pleat: a wedge whose outer edge bulges, so the rim scallops
      return `<path d="M${P(rIn, a0)} L${P(rOut - dip, a0)} Q${P(rOut + dip, am)} ${P(rOut - dip, a1)} L${P(rIn, a1)} Z" fill="${i % 2 ? dark : light}"/>`;
    }).join("");
  const tail = (sx: number) => {
    // a satin strip from under the ring to a swallowtail, fanned out a little
    const x0 = cx + sx * 8, x1 = cx + sx * 44, y0 = cy + 40, y1 = 276, w = 40;
    const pts = [[x0 - w / 2, y0], [x0 + w / 2, y0], [x1 + w / 2, y1], [x1, y1 - 20], [x1 - w / 2, y1]];
    const stripe = [[x0 - 4, y0], [x0 + 4, y0], [x1 + 4, y1 - 16], [x1 - 4, y1 - 16]];
    const pt = (q: number[][]) => q.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
    return `<polygon points="${pt(pts)}" fill="url(#satin)"/><polygon points="${pt(stripe)}" fill="url(#metal)" opacity="0.9"/>`;
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${ROSETTE.w}" height="${ROSETTE.h}" viewBox="0 0 ${ROSETTE.w} ${ROSETTE.h}">
  <defs>
    <linearGradient id="satin" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${shade(color, -0.45)}"/><stop offset="0.35" stop-color="${shade(color, 0.12)}"/>
      <stop offset="0.6" stop-color="${color}"/><stop offset="1" stop-color="${shade(color, -0.5)}"/>
    </linearGradient>
    <linearGradient id="metal" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#fff4c7"/><stop offset="0.35" stop-color="#e9c763"/><stop offset="0.65" stop-color="#b88a2c"/><stop offset="1" stop-color="#f3d77e"/>
    </linearGradient>
    <radialGradient id="sheen" cx="0.32" cy="0.25" r="0.75">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.32"/><stop offset="0.5" stop-color="#ffffff" stop-opacity="0.04"/><stop offset="1" stop-color="#000000" stop-opacity="0.22"/>
    </radialGradient>
    <radialGradient id="face" cx="0.5" cy="0.4" r="0.7"><stop offset="0" stop-color="#22261f"/><stop offset="1" stop-color="#0b0c0a"/></radialGradient>
    <filter id="drop" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5"/></filter>
  </defs>
  <ellipse cx="${cx + 4}" cy="${cy + 10}" rx="94" ry="94" fill="#000" opacity="0.55" filter="url(#drop)"/>
  ${tail(-1)}${tail(1)}
  <circle cx="${cx}" cy="${cy}" r="96" fill="${shade(color, -0.55)}"/>
  ${ring(44, 56, 92, 3, shade(color, 0.1), shade(color, -0.28))}
  <circle cx="${cx}" cy="${cy}" r="58" fill="${shade(color, -0.6)}" opacity="0.6"/>
  ${ring(32, 42, 59, 2, "#f0d374", "#a87c25")}
  <circle cx="${cx}" cy="${cy}" r="96" fill="url(#sheen)"/>
  <circle cx="${cx}" cy="${cy}" r="44" fill="url(#metal)"/>
  <circle cx="${cx}" cy="${cy}" r="44" fill="none" stroke="#6b4f16" stroke-width="1.2" opacity="0.7"/>
  <circle cx="${cx}" cy="${cy}" r="${ROSETTE.face + 1.5}" fill="#5a4212" opacity="0.6"/>
  <circle cx="${cx}" cy="${cy}" r="${ROSETTE.face}" fill="url(#face)"/>
</svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

/** The tote board: OFFICIAL lamp, the first three home, and the backed runner if it missed the frame. */
function tote(b: Bet, race: RaceResult, origin: string): Node {
  const track = TRACKS.find((t) => t.id === b.trackId);
  const field = (track?.runners ?? []).map((r, i) => ({ r, i, ppm: race.changePpm[i] })).sort((x, y) => y.ppm - x.ppm);
  const cells = field.slice(0, 3).map((f, k) => ({ ...f, k }));
  const mineAt = field.findIndex((f) => f.i === b.horse);
  if (mineAt > 2) cells.push({ ...field[mineAt], k: mineAt });
  const cell = (c: (typeof cells)[number]) => {
    const mine = c.i === b.horse;
    return h({ flex: 1, alignItems: "center", gap: 12, padding: "0 16px", borderLeft: "2px solid #242822", background: mine ? "#171b15" : "transparent" },
      h({ ...mono(21, 700), color: c.k === 0 ? C.up : C.muted, width: 40, flexShrink: 0 }, ordinal(c.k + 1)),
      logo(c.r.symbol, c.r.silks, c.r.color, 36, origin),
      h({ flexDirection: "column", gap: 2 },
        h({ fontSize: 24, fontWeight: 600, color: mine ? C.text : "#c9cdc7" }, c.r.symbol),
        h({ ...mono(19), color: c.ppm >= 0 ? C.up : C.down }, pct(c.ppm))));
  };
  return h({ position: "absolute", left: 56, right: 56, bottom: 40, height: 96, background: "#0a0b09", border: "2px solid #242822", borderRadius: 14, overflow: "hidden" },
    h({ width: 156, flexShrink: 0, alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 4 },
      h({ ...mono(22, 700), color: "#ff5b45", letterSpacing: 3 }, "OFFICIAL"),
      h({ fontSize: 17, color: C.dim }, `${track?.name ?? ""} track`)),
    ...cells.map(cell));
}

function card(b: Bet | null, race: RaceResult | null, origin: string, photo: string): Node {
  const root = { width: 1200, height: 630, boxSizing: "border-box", background: C.bg, color: C.text, fontFamily: "Geist", fontWeight: 400, position: "relative" };
  const backdrop = [
    img(photo, 960, { position: "absolute", left: 260, top: 0, width: 960, height: 503 }),
    h({ position: "absolute", left: 0, top: 0, width: 1200, height: 630,
      backgroundImage: "linear-gradient(90deg, #070807 0%, #070807 26%, rgba(7,8,7,0.88) 44%, rgba(7,8,7,0.3) 66%, rgba(7,8,7,0.05) 100%)" }),
    h({ position: "absolute", left: 0, top: 300, width: 1200, height: 330, backgroundImage: "linear-gradient(180deg, rgba(7,8,7,0) 0%, rgba(7,8,7,0.85) 55%, #070807 75%)" }),
  ];
  const brand = h({ position: "absolute", left: 60, top: 46, alignItems: "center", gap: 12 }, img(MARK, 46), h({ fontSize: 27, fontWeight: 600, letterSpacing: 2.6 }, "TREMOR"));
  if (!b) return h(root, ...backdrop, brand,
    h({ position: "absolute", left: 64, top: 200, flexDirection: "column", width: 560, gap: 20 },
      h({ fontSize: 76, fontWeight: 600, letterSpacing: -3, lineHeight: 1 }, "Race the market."),
      h({ fontSize: 32, color: C.muted, lineHeight: 1.3 }, "Six tokens run for sixty seconds on live prices. Back one, and the biggest move takes the pot.")));

  const sym = b.runner?.symbol ?? "a runner";
  const color = b.runner?.color ?? C.up;
  const won = b.result === "won";
  const winnerIdx = race ? race.changePpm.indexOf(Math.max(...race.changePpm.slice(0, TRACKS.find((t) => t.id === b.trackId)?.runners.length ?? 6))) : -1;
  const winnerSym = winnerIdx >= 0 ? TRACKS.find((t) => t.id === b.trackId)?.runners[winnerIdx]?.symbol : null;
  const rank = race ? [...race.changePpm].sort((x, y) => y - x).indexOf(race.changePpm[b.horse]) + 1 : 0;
  const kicker = won ? `${sym} wins race ${b.raceId}` : winnerSym && b.result === "lost" ? `${winnerSym} won race ${b.raceId}` : `Race ${b.raceId}`;
  const hero = won ? { text: `${mult(b).toFixed(2)}x`, color: C.up, size: 136 }
    : b.result === "lost" ? { text: `-${sol(b.stake)} SOL`, color: C.down, size: 96 }
    : { text: b.result === "refunded" ? "Refunded" : "Racing", color: C.text, size: 104 };
  const sub = won ? `Backed for ${sol(b.stake)} SOL, paid ${sol(b.payout)} SOL`
    : b.result === "lost" ? `Backed ${sym}${rank ? `, finished ${ordinal(rank)}` : ""}`
    : b.result === "refunded" ? `Every ticket paid back, ${sol(b.stake)} SOL on ${sym}` : `${sol(b.stake)} SOL on ${sym}`;

  const textBlock = h({ flexDirection: "column", width: 520 },
    h({ fontSize: 34, fontWeight: 600, letterSpacing: -0.6 }, kicker),
    h({ fontSize: hero.size, fontWeight: 600, color: hero.color, letterSpacing: -hero.size * 0.045, lineHeight: 1.02, marginLeft: -5, whiteSpace: "nowrap" }, hero.text),
    h({ fontSize: 26, color: "#b9beb8", marginTop: 6 }, sub));
  const main = won
    ? h({ position: "absolute", left: 44, top: 108, alignItems: "flex-start", gap: 22 },
        h({ position: "relative", width: ROSETTE.w, height: ROSETTE.h, flexShrink: 0, marginTop: -6 },
          img(rosette(color), ROSETTE.w, { position: "absolute", left: 0, top: 0, width: ROSETTE.w, height: ROSETTE.h }),
          h({ position: "absolute", left: ROSETTE.cx - 30, top: ROSETTE.cy - 30 }, logo(sym, b.runner?.silks ?? "", color, 60, origin))),
        h({ marginTop: 34 }, textBlock))
    : h({ position: "absolute", left: 64, top: 168 }, textBlock);
  return h(root, ...backdrop, brand, main, race ? tote(b, race, origin) : null);
}

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const q = parse(url);
  const { bet, race } = q ? await lookupWithRace(q) : { bet: null, race: null };
  const final = !!bet && (bet.claimed || bet.result === "lost") && (!!race || bet.result === "refunded");
  return new ImageResponse(card(bet, race, url.origin, await PHOTO) as unknown as ConstructorParameters<typeof ImageResponse>[0], {
    width: 1200, height: 630, fonts: await FONTS,
    headers: { "cache-control": final ? "public, max-age=3600, s-maxage=31536000, immutable" : "public, max-age=60, s-maxage=60" },
  });
}
