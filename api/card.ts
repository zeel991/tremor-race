// The share preview image (1200x630) for one ticket. Left: what the ticket did. Right: the race
// itself, every runner's move over the 60 seconds in finishing order, with the backed runner in
// its colour. Everything on it is read from chain, so a card cannot claim a win that didn't happen.
import { readFile } from "node:fs/promises";
import { ImageResponse } from "@vercel/og";
import type { Bet, RaceResult } from "../client/history.js";
import { TRACKS } from "../client/tracks.js";
import { parse, lookupWithRace, sol, mult } from "./_ticket.js";

const LOGO: Record<string, string> = {
  SOL: "sol.png", BTC: "btc.png", ETH: "eth.png", XRP: "xrp.png", SUI: "sui.png", HYPE: "hype.jpg", BONK: "bonk.jpg", WIF: "wif.jpg",
  PEPE: "pepe.jpeg", DOGE: "doge.png", FART: "fartcoin.jpg", PENGU: "pengu.png", JUP: "jup.png", JTO: "jto.png", RAY: "ray.jpg",
  PYTH: "pyth.png", DRIFT: "drift.png", AAPL: "apple.svg", NVDA: "nvidia.svg", TSLA: "tesla.svg",
};
const C = { bg: "#0b0c0b", panel: "#121412", lane: "#1a1d1a", text: "#eceee9", muted: "#959c96", dim: "#5d635e", bar: "#3b403c", up: "#c8f04b", down: "#ff6f61", ink: "#151b06" };
const MARK = `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="${C.up}"/><path d="M5 17h5l2.5-7 4 13 3-9 2 3H27" fill="none" stroke="${C.ink}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`)}`;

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

/** The field in finishing order, each move as a bar from a shared zero line. */
function board(b: Bet, race: RaceResult | null, origin: string): Node {
  const track = TRACKS.find((t) => t.id === b.trackId);
  const runners = (track?.runners ?? []).map((r, i) => ({ ...r, i, ppm: race?.changePpm[i] ?? null, won: !!race && ((race.winnerMask >> i) & 1) === 1 }));
  const ranked = race ? [...runners].sort((x, y) => (y.ppm ?? 0) - (x.ppm ?? 0)) : runners;
  const W = 150;
  const pos = Math.max(0, ...runners.map((r) => r.ppm ?? 0)), neg = Math.max(0, ...runners.map((r) => -(r.ppm ?? 0)));
  const span = pos + neg || 1, zero = (neg / span) * W;
  const lane = (r: (typeof runners)[number], k: number): Node => {
    const mine = r.i === b.horse;
    const len = r.ppm === null ? 0 : Math.max(4, (Math.abs(r.ppm) / span) * W);
    const left = r.ppm !== null && r.ppm < 0 ? zero - len : zero;
    return h({ alignItems: "center", height: 66, padding: "0 16px", borderRadius: 14, background: mine ? C.lane : "transparent", gap: 14 },
      h({ ...mono(22, 700), width: 40, color: r.won ? C.up : mine ? C.text : C.dim }, race ? ordinal(k + 1) : ""),
      logo(r.symbol, r.silks, r.color, 40, origin),
      h({ fontSize: 26, fontWeight: 600, width: 100, color: mine ? C.text : C.muted }, r.symbol),
      race ? h({ position: "relative", width: W, height: 66 },
        h({ position: "absolute", left: zero, top: 12, width: 2, height: 42, background: C.bar }),
        h({ position: "absolute", left, top: 26, width: len, height: 14, borderRadius: 7, background: mine ? r.color : C.bar })) : null,
      race ? h({ ...mono(22), width: 104, justifyContent: "flex-end", color: mine ? C.text : C.muted }, pct(r.ppm ?? 0)) : null);
  };
  return h({ flexDirection: "column", width: 560, flexShrink: 0, padding: "24px 12px 12px", background: C.panel, borderRadius: 22 },
    h({ justifyContent: "space-between", padding: "0 16px 12px", fontSize: 22, color: C.muted },
      h({}, race ? "Result after 60 seconds" : "The field"), h({ color: C.dim }, track ? `${track.name} track` : "")),
    ...ranked.map(lane));
}

function card(b: Bet | null, race: RaceResult | null, origin: string): Node {
  const root = { width: 1200, height: 630, boxSizing: "border-box", background: C.bg, color: C.text, fontFamily: "Geist", fontWeight: 400 };
  if (!b) return h({ ...root, flexDirection: "column", justifyContent: "center", padding: "0 96px", gap: 28 },
    h({ alignItems: "center", gap: 18 }, img(MARK, 72), h({ fontSize: 56, fontWeight: 600, letterSpacing: -1.5 }, "Tremor")),
    h({ fontSize: 40, color: C.muted, maxWidth: 760, lineHeight: 1.3 }, "Six tokens race for sixty seconds on live prices. Back one, and the biggest move takes the pot."));

  const sym = b.runner?.symbol ?? "a runner";
  const rank = race ? [...race.changePpm].sort((x, y) => y - x).indexOf(race.changePpm[b.horse]) + 1 : 0;
  const hero =
    b.result === "won" ? { text: `${mult(b).toFixed(2)}x`, color: C.up, size: 176 }
    : b.result === "lost" ? { text: `-${sol(b.stake)} SOL`, color: C.down, size: 100 }
    : b.result === "refunded" ? { text: "Refunded", color: C.text, size: 100 }
    : { text: "Racing", color: C.text, size: 112 };
  const line1 =
    b.result === "won" ? `Backed ${sym} and won` : b.result === "lost" ? `Backed ${sym}${rank && race ? `, finished ${ordinal(rank)}` : ""}`
    : b.result === "refunded" ? "Every ticket paid back" : `Backed ${sym}`;
  const line2 =
    b.result === "won" ? `${sol(b.payout)} SOL from a ${sol(b.stake)} SOL ticket` : b.result === "lost" ? "Not this time"
    : b.result === "refunded" ? `${sol(b.stake)} SOL returned on ${sym}` : `${sol(b.stake)} SOL ticket`;

  return h({ ...root, padding: "52px 56px 52px 72px", justifyContent: "space-between", alignItems: "center" },
    h({ flexDirection: "column", justifyContent: "space-between", height: "100%", width: 460 },
      h({ alignItems: "center", gap: 14 }, img(MARK, 46), h({ fontSize: 32, fontWeight: 600, letterSpacing: -0.8 }, "Tremor")),
      h({ flexDirection: "column" },
        h({ fontSize: 26, color: C.muted, marginBottom: 6 }, `Race ${b.raceId}`),
        h({ fontSize: hero.size, fontWeight: 600, color: hero.color, letterSpacing: -hero.size * 0.045, lineHeight: 1, marginLeft: -6, whiteSpace: "nowrap" }, hero.text),
        h({ fontSize: 34, fontWeight: 600, marginTop: 22, letterSpacing: -0.5 }, line1),
        h({ fontSize: 28, color: C.muted, marginTop: 8 }, line2)),
      h({ ...mono(20), color: C.dim }, "tremor.in  /  settled on Solana")),
    board(b, race, origin));
}

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const q = parse(url);
  const { bet, race } = q ? await lookupWithRace(q) : { bet: null, race: null };
  const final = !!bet && (bet.claimed || bet.result === "lost") && (!!race || bet.result === "refunded");
  return new ImageResponse(card(bet, race, url.origin) as unknown as ConstructorParameters<typeof ImageResponse>[0], {
    width: 1200, height: 630, fonts: await FONTS,
    headers: { "cache-control": final ? "public, max-age=3600, s-maxage=31536000, immutable" : "public, max-age=60, s-maxage=60" },
  });
}
