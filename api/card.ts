// The share preview image (1200x630) for one ticket: runner, result, odds, race. Rendered with
// @vercel/og from the ticket's on-chain record, so the card cannot claim a win that didn't happen.
import { ImageResponse } from "@vercel/og";
import type { Bet } from "../client/history.js";
import { parse, lookup, sol, mult, movePct, trackName } from "./_ticket.js";

const LOGO: Record<string, string> = {
  SOL: "sol.png", BTC: "btc.png", ETH: "eth.png", XRP: "xrp.png", SUI: "sui.png", HYPE: "hype.jpg", BONK: "bonk.jpg", WIF: "wif.jpg",
  PEPE: "pepe.jpeg", DOGE: "doge.png", FART: "fartcoin.jpg", PENGU: "pengu.png", JUP: "jup.png", JTO: "jto.png", RAY: "ray.jpg",
  PYTH: "pyth.png", DRIFT: "drift.png", AAPL: "apple.svg", NVDA: "nvidia.svg", TSLA: "tesla.svg",
};
const C = { bg: "#0a0b0a", surface: "#121513", line: "rgba(255,255,255,0.13)", text: "#eceee9", muted: "#949b95", dim: "#646b65", up: "#c8f04b", down: "#ff6f61", ink: "#151b06" };
const MARK = `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 32 32"><rect width="32" height="32" rx="9" fill="${C.up}"/><path d="M5 17h5l2.5-7 4 13 3-9 2 3H27" fill="none" stroke="${C.ink}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`)}`;

type Node = { type: string; props: Record<string, unknown> };
const h = (type: string, style: Record<string, unknown>, ...children: (Node | string | null | false)[]): Node =>
  ({ type, props: { style: { display: "flex", ...style }, children: children.filter((c) => c !== null && c !== false) } });
const img = (src: string, size: number, style: Record<string, unknown> = {}): Node => ({ type: "img", props: { src, width: size, height: size, style } });

function card(b: Bet | null, origin: string): Node {
  if (!b) return h("div", { width: 1200, height: 630, background: C.bg, color: C.text, alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 24 },
    img(MARK, 120), h("div", { fontSize: 64, fontWeight: 700 }, "Tremor"), h("div", { fontSize: 32, color: C.muted }, "The market is the racetrack."));
  const color = b.runner?.color ?? C.up;
  const sym = b.runner?.symbol ?? "Runner";
  const file = LOGO[sym];
  const won = b.result === "won", lost = b.result === "lost";
  const big = won ? `+${sol(b.payout - b.stake)} SOL` : lost ? `-${sol(b.stake)} SOL` : `${sol(b.stake)} SOL`;
  const kicker = won ? `BACKED ${sym} · WON` : lost ? `BACKED ${sym}` : b.result === "refunded" ? "NO CONTEST · REFUNDED" : `BACKED ${sym} · RACING`;
  const sub = won ? `${sol(b.stake)} SOL stake  ·  paid ${sol(b.payout)} SOL  ·  ${mult(b).toFixed(2)}x` : `${sol(b.stake)} SOL stake`;
  const logo = file
    ? h("div", { width: 196, height: 196, borderRadius: 98, border: `8px solid ${color}`, background: C.surface, alignItems: "center", justifyContent: "center", overflow: "hidden" },
        img(`${origin}/tokens/${file}`, file.endsWith(".svg") ? 110 : 180, { borderRadius: 90 }))
    : h("div", { width: 196, height: 196, borderRadius: 98, border: `8px solid ${color}`, background: C.surface, alignItems: "center", justifyContent: "center", fontSize: 72, fontWeight: 700, color }, b.runner?.silks ?? sym.slice(0, 2));
  return h("div", { width: 1200, height: 630, boxSizing: "border-box", flexDirection: "column", justifyContent: "space-between", padding: "52px 64px", color: C.text, fontFamily: "sans-serif",
    background: `radial-gradient(circle at 12% 18%, ${color}55 0%, ${C.bg} 55%)`, backgroundColor: C.bg },
    h("div", { justifyContent: "space-between", alignItems: "center" },
      h("div", { alignItems: "center", gap: 16 }, img(MARK, 56), h("div", { fontSize: 40, fontWeight: 700, letterSpacing: -1 }, "Tremor")),
      h("div", { fontSize: 30, color: C.muted }, `${trackName(b)} · Race #${b.raceId}`)),
    h("div", { alignItems: "center", gap: 52 },
      logo,
      h("div", { flexDirection: "column", gap: 8 },
        h("div", { fontSize: 30, color: C.muted, letterSpacing: 3 }, kicker),
        h("div", { fontSize: 120, fontWeight: 700, letterSpacing: -4, color: won ? C.up : lost ? C.down : C.text, lineHeight: 1.05 }, big),
        h("div", { fontSize: 32, color: C.muted }, sub))),
    h("div", { justifyContent: "space-between", alignItems: "center", borderTop: `2px solid ${C.line}`, paddingTop: 26, fontSize: 28 },
      h("div", { color: C.muted }, b.move !== null && b.result !== "pending" ? `${sym} ${movePct(b.move)} in 60 seconds` : "Six tokens · sixty seconds · live prices"),
      h("div", { color: C.dim }, "Settled on Solana · tremor.in")));
}

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const q = parse(url);
  const b = q ? await lookup(q).catch(() => null) : null;
  const final = !!b && (b.claimed || b.result === "lost");
  return new ImageResponse(card(b, url.origin) as unknown as ConstructorParameters<typeof ImageResponse>[0], {
    width: 1200, height: 630,
    headers: { "cache-control": final ? "public, max-age=3600, s-maxage=31536000, immutable" : "public, max-age=60, s-maxage=60" },
  });
}
