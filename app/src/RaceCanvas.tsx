// The race, drawn on canvas.
// Camera follows the leader; the gap behind it is the real gap in % move, rescaled to the field's spread.
// Runners leave a glowing wake whose length is their recent speed; sparks fly when one gains.
// The finish line sweeps in over the final stretch and a flash marks the gun.
import { useEffect, useRef } from "react";
import { LINEUP } from "../../client/derby";
import type { HistoryPoint, RaceView } from "./useDerby";
import { LOGO_IMG, type Phase } from "./ui";

export interface RaceFrame { race: RaceView; ppm: number[]; history: HistoryPoint[]; phase: Phase }

interface Spark { x: number; y: number; vx: number; vy: number; life: number; color: string }

export function RaceCanvas({ frame, height = 440 }: { frame: RaceFrame; height?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const f = useRef(frame);
  f.current = frame;

  useEffect(() => {
    const cv = canvas.current!;
    const ctx = cv.getContext("2d")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let W = 0, H = 0, dpr = 1, raf = 0, last = performance.now();
    const pos = LINEUP.map(() => NaN);
    let scale = 0, flash = 0, flashedFor = -1, shake = 0;
    const sparks: Spark[] = [];
    const prevPpm = LINEUP.map(() => 0);

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = cv.getBoundingClientRect();
      W = r.width; H = r.height;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);

    const draw = (ts: number) => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.05, (ts - last) / 1000); last = ts;
      const { race, ppm, history, phase } = f.current;
      const now = Date.now() / 1000;
      const done = phase === "finished" || phase === "cancelled";
      const t = done ? 1 : Math.max(0, Math.min(1, (now - race.startTs) / race.raceSecs));
      const left = race.endTs - now;
      const slow = !done && left < 4 && left > 0; // the final seconds ease into slow motion
      const narrow = W < 640;
      const labelW = narrow ? 54 : 76;
      const laneTop = 18, laneH = (H - laneTop * 2) / LINEUP.length;
      const leaderX = W * (narrow ? 0.7 : 0.74);

      // camera scale: spread between first and last, eased
      const lead = Math.max(...ppm), tail = Math.min(...ppm);
      const spread = Math.max(lead - tail, 40);
      const targetScale = (leaderX - labelW - 50) / spread;
      scale = scale === 0 ? targetScale : scale + (targetScale - scale) * Math.min(1, dt * (slow ? 0.8 : 2.5));
      const ease = reduce ? 1 : Math.min(1, dt * (slow ? 2 : 6));

      // finish flash: once, when the clock runs out
      if (!reduce && left <= 0 && flashedFor !== race.id && phase !== "betting") { flash = 1; shake = 1; flashedFor = race.id; }
      flash = Math.max(0, flash - dt * 1.4);
      shake = Math.max(0, shake - dt * 2.5);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const zoom = slow && !reduce ? 1 + (4 - left) * 0.012 : 1;
      const jx = shake > 0 ? (Math.random() - 0.5) * 6 * shake : 0;
      ctx.translate(W / 2 + jx, H / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-W / 2, -H / 2);

      // track: scrolling distance posts give a sense of speed
      const speed = done ? 0 : 140;
      const off = ((now * speed) % 80 + 80) % 80;
      ctx.strokeStyle = "rgba(255,255,255,0.035)";
      ctx.lineWidth = 1;
      for (let x = labelW - off; x < W; x += 80) {
        if (x < labelW) continue;
        ctx.beginPath(); ctx.moveTo(x, laneTop); ctx.lineTo(x, H - laneTop); ctx.stroke();
      }

      // finish line: sweeps in during the last quarter, meets the leader at the gun
      const finishX = done ? leaderX + 26 : leaderX + 26 + Math.max(0, left / race.raceSecs) * W * 3.2;
      if (finishX < W + 20) {
        const sq = 7;
        for (let y = laneTop, row = 0; y < H - laneTop; y += sq, row++) {
          for (let c = 0; c < 2; c++) {
            ctx.fillStyle = (row + c) % 2 ? "rgba(236,238,233,0.85)" : "rgba(10,11,10,0.9)";
            ctx.fillRect(finishX + c * sq, y, sq, sq);
          }
        }
      }

      const ranked = ppm.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p);
      LINEUP.forEach((h, i) => {
        const mid = laneTop + laneH * i + laneH / 2;
        // lane
        ctx.strokeStyle = "rgba(255,255,255,0.06)";
        ctx.setLineDash([3, 7]);
        ctx.beginPath(); ctx.moveTo(labelW, laneTop + laneH * (i + 1)); ctx.lineTo(W, laneTop + laneH * (i + 1)); ctx.stroke();
        ctx.setLineDash([]);

        const target = done && race.status === "finished" ? leaderX - (Math.max(...race.changePpm) - race.changePpm[i]) * scale : leaderX - (lead - ppm[i]) * scale;
        pos[i] = Number.isNaN(pos[i]) ? target : pos[i] + (target - pos[i]) * ease;
        const x = pos[i];
        const won = done && race.status === "finished" && (race.winnerMask & (1 << i)) !== 0;
        const dim = done && race.status === "finished" && !won;

        // speed over the last ~3 s from the recorded history
        const past = history.length ? history.find((p) => p.t >= now - 3) ?? history[0] : null;
        const vel = past ? (ppm[i] - past.ppm[i]) / Math.max(1, now - past.t) : 0;
        const wake = done ? 30 : 46 + Math.min(130, Math.abs(vel) * 9) + t * 30;

        // wake
        const g = ctx.createLinearGradient(x - wake, 0, x, 0);
        g.addColorStop(0, "transparent");
        g.addColorStop(1, h.color);
        ctx.globalAlpha = dim ? 0.18 : 0.85;
        ctx.strokeStyle = g;
        ctx.lineCap = "round";
        ctx.lineWidth = 7;
        ctx.shadowColor = h.color; ctx.shadowBlur = reduce ? 0 : 16;
        ctx.beginPath(); ctx.moveTo(x - wake, mid); ctx.lineTo(x - 10, mid); ctx.stroke();
        ctx.lineWidth = 2; ctx.globalAlpha = dim ? 0.25 : 1;
        ctx.beginPath(); ctx.moveTo(x - wake * 1.4, mid); ctx.lineTo(x - 10, mid); ctx.stroke();
        ctx.shadowBlur = 0;

        // sparks when a runner gains ground
        if (!reduce && !done && ppm[i] - prevPpm[i] > 0.5 && Math.random() < 0.6) {
          for (let k = 0; k < 4; k++) sparks.push({ x: x - 12, y: mid, vx: -60 - Math.random() * 140, vy: (Math.random() - 0.5) * 60, life: 1, color: h.color });
        }
        prevPpm[i] = ppm[i];

        // runner
        const r = laneH * 0.27;
        ctx.globalAlpha = dim ? 0.4 : 1;
        ctx.fillStyle = h.color;
        ctx.shadowColor = h.color; ctx.shadowBlur = reduce ? 0 : won ? 30 : 18;
        ctx.beginPath(); ctx.arc(x, mid, r, 0, Math.PI * 2); ctx.fill();
        ctx.shadowBlur = 0;
        const logo = LOGO_IMG[h.symbol];
        if (logo?.complete && logo.naturalWidth) {
          ctx.save();
          ctx.beginPath(); ctx.arc(x, mid, r - 2, 0, Math.PI * 2); ctx.clip();
          ctx.drawImage(logo, x - r + 2, mid - r + 2, (r - 2) * 2, (r - 2) * 2);
          ctx.restore();
        } else {
          ctx.fillStyle = "#fff";
          ctx.font = `${Math.round(r * 1.05)}px 'Geist Variable', sans-serif`;
          ctx.textAlign = "center"; ctx.textBaseline = "middle";
          ctx.fillText(h.silks, x, mid + 1);
        }
        ctx.textBaseline = "middle";

        // leader ring
        const rank = ranked.findIndex((q) => q.i === i) + 1;
        if ((rank === 1 && !done) || won) {
          ctx.strokeStyle = won ? "#c8f04b" : "rgba(236,238,233,0.7)";
          ctx.lineWidth = 1.5;
          const pulse = reduce ? 0 : (Math.sin(ts / 180) + 1) * 2;
          ctx.beginPath(); ctx.arc(x, mid, r + 5 + pulse, 0, Math.PI * 2); ctx.stroke();
        }

        // move label after the runner
        const shown = done && race.status === "finished" ? race.changePpm[i] : ppm[i];
        ctx.textAlign = "left";
        ctx.font = "500 12px 'Geist Mono Variable', monospace";
        ctx.fillStyle = shown >= 0 ? "#c8f04b" : "#ff6f61";
        if (!narrow || rank <= 3) ctx.fillText(`${shown >= 0 ? "+" : ""}${(shown / 1e4).toFixed(4)}%`, x + r + 10, mid + 1);

        // lane label, fixed
        ctx.globalAlpha = dim ? 0.4 : 1;
        ctx.fillStyle = "rgba(10,11,10,0.9)";
        ctx.fillRect(0, mid - laneH / 2 + 2, labelW - 6, laneH - 4);
        ctx.font = "600 13px 'Geist Variable', sans-serif";
        ctx.fillStyle = h.color;
        ctx.fillText(h.symbol, 4, mid - 6);
        ctx.font = "500 11px 'Geist Mono Variable', monospace";
        ctx.fillStyle = "rgba(236,238,233,0.45)";
        ctx.fillText(`P${rank}`, 4, mid + 10);
        ctx.globalAlpha = 1;
      });

      // sparks
      for (let k = sparks.length - 1; k >= 0; k--) {
        const s = sparks[k];
        s.life -= dt * 2.2; s.x += s.vx * dt; s.y += s.vy * dt;
        if (s.life <= 0) { sparks.splice(k, 1); continue; }
        ctx.globalAlpha = s.life;
        ctx.fillStyle = s.color;
        ctx.fillRect(s.x, s.y, 2, 2);
      }
      ctx.globalAlpha = 1;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // slow-motion vignette
      if (slow && !reduce) {
        const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.7);
        v.addColorStop(0, "transparent");
        v.addColorStop(1, `rgba(0,0,0,${0.12 * (4 - left)})`);
        ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
      }
      if (flash > 0) { ctx.fillStyle = `rgba(245,247,240,${flash * 0.85})`; ctx.fillRect(0, 0, W, H); }
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  return <canvas ref={canvas} className="race-canvas" style={{ height }} aria-label="Live race track" role="img" />;
}
