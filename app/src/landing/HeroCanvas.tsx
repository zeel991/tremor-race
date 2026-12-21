// Full-bleed live seismograph for the landing hero.
// Drawn on canvas from the oracle prices (one sample a second) with a smooth scrolling pen.
// Reads data through refs, so React never re-renders per frame.
import { useEffect, useRef } from "react";
import { LINEUP } from "../../../client/derby";
import type { PricePoint } from "../useDerby";

const WINDOW_S = 75;

export function HeroCanvas({ prices }: { prices: PricePoint[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const data = useRef(prices);
  const mouse = useRef<{ x: number; y: number } | null>(null);
  data.current = prices;

  useEffect(() => {
    const cv = canvas.current!;
    const ctx = cv.getContext("2d")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0, H = 0, dpr = 1, raf = 0, lastDraw = 0;
    const base: (number | null)[] = LINEUP.map(() => null);
    const amp: number[] = LINEUP.map(() => 0.0004);
    const focus: number[] = LINEUP.map(() => 0);

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = cv.getBoundingClientRect();
      W = r.width; H = r.height;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);

    const onMove = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      mouse.current = { x: e.clientX - r.left, y: e.clientY - r.top };
      cv.parentElement?.style.setProperty("--mx", `${e.clientX - r.left}px`);
      cv.parentElement?.style.setProperty("--my", `${e.clientY - r.top}px`);
    };
    const onLeave = () => { mouse.current = null; };
    cv.parentElement?.addEventListener("pointermove", onMove);
    cv.parentElement?.addEventListener("pointerleave", onLeave);

    const draw = (ts: number) => {
      raf = requestAnimationFrame(draw);
      if (reduce && ts - lastDraw < 1000) return;
      lastDraw = ts;
      const narrow = W < 760;
      const top = narrow ? 40 : 70, bottom = narrow ? 20 : 60;
      const penX = narrow ? W - 16 : W - 190;
      const laneH = (H - top - bottom) / LINEUP.length;
      const now = Date.now() / 1000 - 1.05; // pen trails the newest sample, so the line never jumps
      // the window, plus the last sample before it so every line starts at the left edge
      const all = data.current, from = now - WINDOW_S - 2;
      let k = all.findIndex((p) => p.t >= from);
      if (k < 0) k = all.length;
      const pts = all.slice(Math.max(0, k - 30));
      const xOf = (t: number) => penX - ((now - t) / WINDOW_S) * penX;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);

      // time grid: one line every 5 seconds, anchored to real time so it scrolls with the pen
      ctx.lineWidth = 1;
      for (let t = Math.ceil((now - WINDOW_S) / 5) * 5; t <= now; t += 5) {
        const x = xOf(t);
        ctx.strokeStyle = t % 15 === 0 ? "rgba(255,255,255,0.06)" : "rgba(255,255,255,0.028)";
        ctx.beginPath(); ctx.moveTo(x, top - 20); ctx.lineTo(x, H - bottom + 20); ctx.stroke();
      }

      const my = mouse.current?.y ?? -1;
      LINEUP.forEach((h, i) => {
        const mid = top + laneH * i + laneH / 2;
        const raw = pts.filter((p) => p.p[i] != null).map((p) => ({ t: p.t, v: p.p[i]! }));
        const before = raw.filter((p) => p.t < from).pop();
        const series = [...(before ? [{ t: from, v: before.v }] : []), ...raw.filter((p) => p.t >= from)];
        const latest = series.length ? series[series.length - 1].v : null;
        if (latest == null) return;
        // ease the baseline and the scale toward the data so nothing snaps
        base[i] = base[i] == null ? latest : base[i]! + (latest - base[i]!) * 0.02;
        const devs = series.map((p) => Math.abs((p.v - base[i]!) / base[i]!));
        const target = Math.max(0.00025, ...devs);
        amp[i] += (target - amp[i]) * 0.04;
        const hovered = my > mid - laneH / 2 && my < mid + laneH / 2;
        focus[i] += ((hovered ? 1 : 0) - focus[i]) * 0.12;
        const y = (v: number) => mid - ((v - base[i]!) / base[i]!) / amp[i] * laneH * 0.4;

        // lane baseline
        ctx.setLineDash([2, 6]);
        ctx.strokeStyle = "rgba(255,255,255,0.07)";
        ctx.beginPath(); ctx.moveTo(0, mid); ctx.lineTo(penX, mid); ctx.stroke();
        ctx.setLineDash([]);

        // one unbroken trace: across a gap in the samples the last known price is held until the
        // next one arrives, then held flat to the pen
        const path = new Path2D();
        let prevT = -Infinity, prevY = 0;
        for (const p of series) {
          const x = xOf(p.t), yy = y(p.v);
          if (prevT === -Infinity) path.moveTo(x, yy);
          else { if (p.t - prevT > 2) path.lineTo(xOf(p.t - 1), prevY); path.lineTo(x, yy); }
          prevT = p.t; prevY = yy;
        }
        const penY = y(latest);
        path.lineTo(penX, penY);

        const a = 0.55 + focus[i] * 0.45;
        ctx.lineJoin = "round"; ctx.lineCap = "round";
        ctx.globalAlpha = a * 0.55;
        ctx.shadowColor = h.color; ctx.shadowBlur = 18;
        ctx.strokeStyle = h.color; ctx.lineWidth = 3 + focus[i] * 2;
        ctx.stroke(path);
        ctx.shadowBlur = 0; ctx.globalAlpha = a;
        ctx.lineWidth = 1.5 + focus[i];
        ctx.stroke(path);

        // the pen
        ctx.globalAlpha = 1;
        ctx.fillStyle = h.color;
        ctx.shadowColor = h.color; ctx.shadowBlur = 14;
        ctx.beginPath(); ctx.arc(penX, penY, 3.5 + focus[i] * 1.5, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;

        if (!narrow) {
          const first = series.find((p) => p.t >= now - 60)?.v ?? series[0].v;
          const ch = ((latest - first) / first) * 100;
          ctx.font = "600 13px 'Geist Variable', sans-serif";
          ctx.fillStyle = h.color;
          ctx.fillText(h.symbol, penX + 20, mid + 4);
          ctx.font = "500 13px 'Geist Mono Variable', monospace";
          ctx.fillStyle = ch >= 0 ? "#c8f04b" : "#ff6f61";
          ctx.globalAlpha = 0.6 + focus[i] * 0.4;
          ctx.fillText(`${ch >= 0 ? "+" : ""}${ch.toFixed(3)}%`, penX + 74, mid + 4);
          ctx.globalAlpha = 1;
        }
      });

      // pen rail
      ctx.strokeStyle = "rgba(200,240,75,0.35)";
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(penX, top - 30); ctx.lineTo(penX, H - bottom + 30); ctx.stroke();
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      cv.parentElement?.removeEventListener("pointermove", onMove);
      cv.parentElement?.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  return <canvas ref={canvas} className="hero-canvas" aria-hidden="true" />;
}
