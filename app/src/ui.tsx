// Shared Tremor UI: routing, brand, number formatting and the live price charts.
import { NAILS, SHOE } from "./brand";
import { useEffect, useRef, useState, type AnchorHTMLAttributes, type ReactNode } from "react";
import { animate, useInView, useReducedMotion } from "motion/react";
import { LINEUP, type HorseInfo } from "../../client/derby";
import type { PricePoint, RaceView } from "./useDerby";

// ---------- routing (no router dependency) ----------
// The race app lives on race.<site> (race.tremor.in); the landing page and share links on the site itself.
// Locally, 127.0.0.1 / localhost is the site and race.localhost the race app (same dev server).
const HOST = window.location.hostname;
export const ON_RACE = HOST.startsWith("race.");
const SITE_HOST = ON_RACE ? HOST.slice(5) : HOST.replace(/^www\./, "");
const RACE_HOST = /^(127\.0\.0\.1|localhost)$/.test(SITE_HOST) ? "race.localhost" : `race.${SITE_HOST}`;
const PORT = window.location.port ? `:${window.location.port}` : "";
export const SITE_ORIGIN = `${window.location.protocol}//${SITE_HOST}${PORT}`;
export const RACE_ORIGIN = `${window.location.protocol}//${RACE_HOST}${PORT}`;
/** A path in the race app ("/", "/memes", "/portfolio"), absolute when we are on the main site. */
export const raceUrl = (path = "/") => (ON_RACE ? path : RACE_ORIGIN + path);
/** A path on the main site, absolute when we are in the race app. */
export const siteUrl = (path = "/") => (ON_RACE ? SITE_ORIGIN + path : path);

export function useRoute() {
  const [path, setPath] = useState(window.location.pathname);
  useEffect(() => {
    const on = () => setPath(window.location.pathname);
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  return path;
}

export function go(to: string) {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

export function A({ to, children, ...rest }: { to: string; children: ReactNode } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      href={to}
      {...rest}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0 || to.startsWith("#") || to.startsWith("http")) return;
        e.preventDefault();
        go(to);
      }}
    >
      {children}
    </a>
  );
}

// ---------- brand ----------

/** The Tremor mark: a racing horseshoe (see brand.ts). */
export function Mark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <mask id="tremor-nails">
        <rect width="32" height="32" fill="#fff" />
        {NAILS.map(([x, y, r]) => <rect key={`${x}${y}`} x={x - 0.6} y={y - 1.15} width="1.2" height="2.3" rx="0.55" fill="#000" transform={`rotate(${r} ${x} ${y})`} />)}
      </mask>
      <path d={SHOE} fill="var(--accent)" mask="url(#tremor-nails)" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <A to={siteUrl("/")} className="wordmark" aria-label="Tremor home">
      <Mark /> Tremor
    </A>
  );
}

// ---------- time + numbers ----------

export function useNow(ms = 250) {
  const [now, setNow] = useState(Date.now() / 1000);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function fmtPrice(n: number) {
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 });
  if (n >= 1) return n.toFixed(4);
  return n.toPrecision(4);
}

export const fmtClock = (s: number) => {
  const v = Math.max(0, Math.ceil(s));
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, "0")}`;
};

export const pctLabel = (x: number | null, dp = 3) => (x == null ? "-" : `${x >= 0 ? "+" : ""}${x.toFixed(dp)}%`);

/** Counts up to `value` once it scrolls into view. Static under reduced motion. */
export function CountUp({ value, decimals = 0, suffix = "" }: { value: number; decimals?: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.6 });
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (reduce || !inView) { el.textContent = value.toFixed(decimals) + suffix; return; }
    const c = animate(0, value, {
      duration: 1.2, ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => { el.textContent = v.toFixed(decimals) + suffix; },
    });
    return () => c.stop();
  }, [inView, value, decimals, suffix, reduce]);
  return <span ref={ref} className="num">{value.toFixed(decimals)}{suffix}</span>;
}

// ---------- price windows (history recorded from the onchain oracle) ----------

export interface Form { t0: number; t1: number; series: { t: number; pct: number }[][]; change: (number | null)[]; span: number }

/** % change of each token from its first sample inside the window. */
export function formWindow(prices: PricePoint[], windowS: number, nowS = Math.floor(Date.now() / 1000)): Form {
  const t1 = nowS, t0 = t1 - windowS;
  const pts = prices.filter((x) => x.t >= t0);
  const series = LINEUP.map((_, i) => {
    // start at the window's left edge from the last price before it, when there is one
    const before = prices.filter((x) => x.t < t0 && x.t >= t0 - 300 && x.p[i] != null).pop();
    const own = pts.filter((x) => x.p[i] != null).map((x) => ({ t: x.t, v: x.p[i]! }));
    const s = before ? [{ t: t0, v: before.p[i]! }, ...own] : own;
    const first = s[0]?.v;
    if (!first) return [];
    return s.map((x) => ({ t: x.t, pct: ((x.v - first) / first) * 100 }));
  });
  const change = series.map((s) => (s.length > 1 ? s[s.length - 1].pct : null));
  const span = pts.length ? pts[pts.length - 1].t - pts[0].t : 0;
  return { t0, t1, series, change, span };
}

/** SVG path for a series: one unbroken line; across a gap in the samples it holds the last known price. */
export function seriesPath(
  s: { t: number; v: number }[], t0: number, t1: number, y: (v: number) => number, W: number, step = false,
) {
  let d = "", prev = -Infinity, lastY = 0;
  for (const p of s) {
    const x = ((p.t - t0) / Math.max(1, t1 - t0)) * W, yy = y(p.v);
    if (prev === -Infinity) d += `M${x.toFixed(1)},${yy.toFixed(1)} `;
    else if (step) d += `H${x.toFixed(1)} V${yy.toFixed(1)} `;
    else {
      if (p.t - prev > 2) d += `H${(((p.t - 1 - t0) / Math.max(1, t1 - t0)) * W).toFixed(1)} `;
      d += `L${x.toFixed(1)},${yy.toFixed(1)} `;
    }
    prev = p.t; lastY = yy;
  }
  void lastY;
  return d;
}

/**
 * Seismograph: one lane per token, all on a shared scale so amplitudes compare honestly.
 * `labels` draws the live % at the pen (right edge).
 */
export function Seismo({ form, height = 300, focus = null, labels = true }: {
  form: Form; height?: number; focus?: number | null; labels?: boolean;
}) {
  const W = 1000, H = height, n = LINEUP.length, lane = H / n, PW = W;
  const maxAbs = Math.max(0.002, ...form.series.flat().map((p) => Math.abs(p.pct)));
  return (
    <div className={`seismo ${labels ? "with-labels" : ""}`}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height }} role="img"
        aria-label="Live percentage move of each token over the selected window">
        <g className="grid">
          {Array.from({ length: 9 }, (_, k) => <line key={k} x1={(PW / 8) * k} x2={(PW / 8) * k} y1={0} y2={H} />)}
        </g>
        {LINEUP.map((h, i) => {
          const mid = lane * i + lane / 2;
          const y = (v: number) => mid - (v / maxAbs) * (lane * 0.44);
          const s = form.series[i].map((p) => ({ t: p.t, v: p.pct }));
          const last = s[s.length - 1];
          const dim = focus !== null && focus !== i;
          return (
            <g key={h.symbol} opacity={dim ? 0.2 : 1} style={{ transition: "opacity .25s" }}>
              <line x1={0} x2={PW} y1={mid} y2={mid} className="lane-zero" vectorEffect="non-scaling-stroke" />
              <path d={seriesPath(s, form.t0, form.t1, y, PW)} fill="none" stroke={h.color} strokeWidth={focus === i ? 2.4 : 1.5}
                strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
              {last && <circle cx={((last.t - form.t0) / Math.max(1, form.t1 - form.t0)) * PW} cy={y(last.v)} r="3.5" fill={h.color} />}
            </g>
          );
        })}
      </svg>
      {labels && (
        <div className="seismo-labels" style={{ height }}>
          {LINEUP.map((h, i) => (
            <div key={h.symbol} style={{ height: lane, opacity: focus !== null && focus !== i ? 0.35 : 1 }}>
              <span className="sym" style={{ color: h.color }}>{h.symbol}</span>
              <span className={`num ${(form.change[i] ?? 0) >= 0 ? "up" : "down"}`}>{pctLabel(form.change[i])}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Small single-token trace for a runner row. */
export function Spark({ form, i, w = 120, h = 30 }: { form: Form; i: number; w?: number; h?: number }) {
  const s = form.series[i].map((p) => ({ t: p.t, v: p.pct }));
  const vals = s.map((p) => p.v);
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals, lo + 0.0005);
  const y = (v: number) => h - 2 - ((v - lo) / (hi - lo)) * (h - 4);
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" x2={w} y1={y(0)} y2={y(0)} stroke="rgb(255 255 255 / .1)" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
      <path d={seriesPath(s, form.t0, form.t1, y, w)} fill="none" stroke={LINEUP[i].color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/** Runner logos served from app/public/tokens: crypto from CoinGecko, stock marks from Simple Icons.
 *  Runners without one (gold, silver) show their short mark instead. */
export const LOGO: Record<string, string> = {
  SOL: "/tokens/sol.png", BTC: "/tokens/btc.png", ETH: "/tokens/eth.png", XRP: "/tokens/xrp.png",
  SUI: "/tokens/sui.png", HYPE: "/tokens/hype.jpg", BONK: "/tokens/bonk.jpg", WIF: "/tokens/wif.jpg",
  PEPE: "/tokens/pepe.jpeg", DOGE: "/tokens/doge.png", FART: "/tokens/fartcoin.jpg", PENGU: "/tokens/pengu.png",
  JUP: "/tokens/jup.png", JTO: "/tokens/jto.png", RAY: "/tokens/ray.jpg", PYTH: "/tokens/pyth.png",
  DRIFT: "/tokens/drift.png", AAPL: "/tokens/apple.svg", NVDA: "/tokens/nvidia.svg", TSLA: "/tokens/tesla.svg",
};
const isMark = (src?: string) => !!src && src.endsWith(".svg");

/** Runner glyph: its logo in a ring of its lane colour. Pass `h` for a runner from another track. */
export function Glyph({ i, h: given, size = 28 }: { i: number; h?: HorseInfo; size?: number }) {
  const h = given ?? LINEUP[i];
  if (!h) return null;
  const src = LOGO[h.symbol];
  return (
    <span className={`glyph ${isMark(src) ? "mark" : ""}`} style={{ width: size, height: size, ["--c" as string]: h.color }}>
      {src ? <img src={src} alt={h.symbol} width={size} height={size} loading="lazy" decoding="async" />
           : <b style={{ fontSize: size * 0.4 }} aria-label={h.symbol}>{h.silks}</b>}
    </span>
  );
}

/** Preloaded logo images for canvas drawing. */
export const LOGO_IMG: Record<string, HTMLImageElement> = typeof Image === "undefined" ? {} :
  Object.fromEntries(Object.entries(LOGO).map(([k, src]) => { const im = new Image(); im.src = src; return [k, im]; }));

// ---------- race phase ----------

export type Phase = "loading" | "betting" | "gates" | "running" | "finished" | "cancelled";
export function phaseOf(r: RaceView | null, now: number): Phase {
  if (!r) return "loading";
  if (r.status === "betting") return now < r.betCloseTs ? "betting" : "gates";
  return r.status;
}

/** Odometer: each digit rolls to its new value. Keys count from the right so digits stay put as length changes. */
export function Odometer({ text }: { text: string }) {
  const chars = [...text];
  return (
    <span className="odo num" aria-label={text}>
      {chars.map((c, k) => {
        const key = chars.length - k;
        if (!/\d/.test(c)) return <span key={key} className="odo-s" aria-hidden="true">{c}</span>;
        return (
          <span key={key} className="odo-d" aria-hidden="true">
            <span className="odo-col" style={{ transform: `translateY(-${Number(c) * 10}%)` }}>
              {"0123456789".split("").map((n) => <span key={n}>{n}</span>)}
            </span>
          </span>
        );
      })}
    </span>
  );
}
