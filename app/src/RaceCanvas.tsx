// The race, drawn as a floodlit night meeting seen side-on from the rail.
// Each runner is a horse and jockey in the token's silks, the token's logo on the cap and the
// lane number on the saddle cloth. The camera follows the leader; the gap behind it is the real
// gap in % move, rescaled to the field's spread.
// Phases: horses stand in the starting stalls while the race moves to the rollup ("gates"),
// the doors spring at the gun, furlong poles count down to the winning post, the picture
// freezes into a photo-finish frame while Solana settles, then the winner is lit up.
import { useEffect, useRef } from "react";
import { LINEUP } from "../../client/derby";
import type { HistoryPoint, RaceView } from "./useDerby";
import { LOGO_IMG, type Phase } from "./ui";

export interface RaceFrame { race: RaceView; ppm: number[]; history: HistoryPoint[]; phase: Phase }

interface Bit { x: number; y: number; vx: number; vy: number; life: number; color: string; size: number }
interface Flash { x: number; y: number; life: number }

const ACCENT = "#c8f04b";
const COATS = ["#6b4226", "#8a4b23", "#4a2e1c", "#7c7f7a", "#2f2622", "#9a7240"];
const MANES = ["#1f1510", "#3a1d0c", "#150e0a", "#3c3e3b", "#100c0a", "#4a321a"];
const TAU = Math.PI * 2;
export const PHOTO_HOLD = 2.8; // seconds the photo-finish print stays up after the line
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// A crowd in the grandstand, drawn once per size and tiled as the camera pans.
function makeStand(w: number, h: number, dpr: number) {
  const c = document.createElement("canvas");
  c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
  const g = c.getContext("2d")!;
  g.scale(dpr, dpr);
  const sky = g.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, "#07090a"); sky.addColorStop(1, "#11161a");
  g.fillStyle = sky; g.fillRect(0, 0, w, h);
  // roof line and tiers
  g.fillStyle = "#0b0e10";
  g.beginPath(); g.moveTo(0, h * 0.3); g.lineTo(w, h * 0.22); g.lineTo(w, h * 0.34); g.lineTo(0, h * 0.42); g.fill();
  const palette = ["#e9ece6", "#c8f04b", "#ff6f61", "#7aa2ff", "#f5c451", "#b8b2a7"];
  for (let row = 0; row < 7; row++) {
    const y = h * 0.46 + row * (h * 0.5 / 7);
    for (let x = 2 + (row % 2) * 3; x < w; x += 6) {
      g.globalAlpha = 0.12 + Math.random() * 0.28;
      g.fillStyle = palette[Math.floor(Math.random() * palette.length)];
      g.fillRect(x, y + Math.random() * 2, 2, 2.4);
    }
  }
  g.globalAlpha = 1;
  return c;
}

export function RaceCanvas({ frame, height }: { frame: RaceFrame; height?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const f = useRef(frame);
  f.current = frame;
  const h = height ?? (typeof window !== "undefined" && window.innerWidth < 640 ? 380 : 500);

  useEffect(() => {
    const cv = canvas.current!;
    const ctx = cv.getContext("2d")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const n = LINEUP.length;
    let W = 0, H = 0, dpr = 1, raf = 0, last = performance.now();
    let stand: HTMLCanvasElement | null = null;
    const pos = LINEUP.map(() => NaN);
    const gait = LINEUP.map((_, i) => i * 0.37); // stride phase per horse, in turns
    let scale = 0, flash = 0, flashedFor = -1, shake = 0;
    let groundV = 0, groundOff = 0, amp = 0;
    const bits: Bit[] = [];
    const flashes: Flash[] = [];

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = cv.getBoundingClientRect();
      W = r.width; H = r.height;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      stand = makeStand(720, Math.max(40, H * 0.2), dpr);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(cv);

    // text inside the unit-scaled horse frame, drawn at a real pixel size so it isn't rounded away
    function unitText(text: string, x: number, y: number, size: number) {
      ctx.save();
      ctx.translate(x, y); ctx.scale(size / 20, size / 20);
      ctx.font = "700 20px 'Geist Variable', sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(text, 0, 1);
      ctx.restore();
    }

    // ── one horse and jockey, in units of body length, facing right, origin at mid-body ──
    function horse(i: number, cx: number, ground: number, u: number, ph: number, a: number, alpha: number, still: boolean) {
      const h = LINEUP[i];
      const coat = COATS[i % COATS.length], mane = MANES[i % MANES.length];
      const bob = Math.sin(ph * 2 * TAU) * 0.018 * a;
      ctx.save();
      ctx.globalAlpha = alpha;
      // shadow on the turf
      ctx.fillStyle = "rgba(0,0,0,0.38)";
      ctx.beginPath(); ctx.ellipse(cx, ground, 0.46 * u, 0.05 * u, 0, 0, TAU); ctx.fill();

      ctx.translate(cx, ground - 0.5 * u + bob * u);
      ctx.scale(u, u);
      ctx.rotate(Math.sin(ph * TAU) * 0.035 * a);
      ctx.lineCap = "round"; ctx.lineJoin = "round";

      const leg = (px: number, py: number, off: number, fore: boolean, color: string) => {
        const p = (ph + off) * TAU;
        const swing = fore ? 0.1 + 0.62 * Math.sin(p) * a : -0.05 + 0.55 * Math.sin(p) * a;
        const fold = Math.max(0, Math.cos(p)) * a;
        const a1 = fore ? swing : swing - 0.3;
        const a2 = fore ? swing - 1.25 * fold : swing + 0.28 + 0.85 * fold;
        const l1 = fore ? 0.24 : 0.26, l2 = 0.25;
        const kx = px + Math.sin(a1) * l1, ky = py + Math.cos(a1) * l1;
        const fx = kx + Math.sin(a2) * l2, fy = ky + Math.cos(a2) * l2;
        ctx.strokeStyle = color;
        ctx.lineWidth = fore ? 0.075 : 0.095;
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(kx, ky); ctx.stroke();
        ctx.lineWidth = 0.042;
        ctx.beginPath(); ctx.moveTo(kx, ky); ctx.lineTo(fx, fy); ctx.stroke();
        ctx.fillStyle = "#0b0908";
        ctx.beginPath(); ctx.arc(fx, fy, 0.03, 0, TAU); ctx.fill();
        return { x: fx, y: fy };
      };

      // far legs, darker
      leg(0.25, 0.06, 0.62, true, mane);
      leg(-0.27, 0.03, 0.12, false, mane);

      // tail streams back with pace
      const flow = 0.4 + 0.6 * a;
      ctx.strokeStyle = mane; ctx.lineWidth = 0.055;
      ctx.beginPath();
      ctx.moveTo(-0.39, -0.08);
      ctx.quadraticCurveTo(-0.56, -0.08 + Math.sin(ph * TAU) * 0.03, -0.5 - 0.18 * flow, 0.2 - 0.17 * flow);
      ctx.stroke();
      ctx.lineWidth = 0.03;
      ctx.beginPath();
      ctx.moveTo(-0.39, -0.06);
      ctx.quadraticCurveTo(-0.54, 0.0, -0.48 - 0.16 * flow, 0.24 - 0.15 * flow + Math.sin(ph * TAU + 1) * 0.03);
      ctx.stroke();

      // body, neck and head in one silhouette
      const shade = ctx.createLinearGradient(0, -0.45, 0, 0.18);
      shade.addColorStop(0, coat); shade.addColorStop(1, mane);
      ctx.fillStyle = shade;
      ctx.beginPath();
      ctx.moveTo(-0.41, -0.02);
      ctx.quadraticCurveTo(-0.40, -0.17, -0.28, -0.16);
      ctx.quadraticCurveTo(-0.05, -0.13, 0.2, -0.17);
      ctx.quadraticCurveTo(0.36, -0.25, 0.47, -0.45);
      ctx.lineTo(0.53, -0.47);
      ctx.quadraticCurveTo(0.66, -0.38, 0.75, -0.29);
      ctx.quadraticCurveTo(0.77, -0.25, 0.72, -0.23);
      ctx.quadraticCurveTo(0.62, -0.27, 0.55, -0.28);
      ctx.quadraticCurveTo(0.47, -0.22, 0.41, -0.1);
      ctx.quadraticCurveTo(0.4, 0.05, 0.33, 0.12);
      ctx.quadraticCurveTo(0.05, 0.19, -0.2, 0.15);
      ctx.quadraticCurveTo(-0.4, 0.12, -0.41, -0.02);
      ctx.fill();
      // ear, eye, mane
      ctx.beginPath(); ctx.moveTo(0.5, -0.46); ctx.lineTo(0.49, -0.54); ctx.lineTo(0.54, -0.47); ctx.fill();
      ctx.fillStyle = "#0b0908";
      ctx.beginPath(); ctx.arc(0.62, -0.36, 0.014, 0, TAU); ctx.fill();
      ctx.strokeStyle = mane; ctx.lineWidth = 0.04;
      ctx.beginPath();
      ctx.moveTo(0.22, -0.19);
      ctx.quadraticCurveTo(0.36 - 0.02 * a, -0.31 + Math.sin(ph * TAU) * 0.015, 0.49, -0.46);
      ctx.stroke();

      // saddle cloth with the lane number
      ctx.fillStyle = "#f3f2ec";
      ctx.fillRect(-0.15, -0.15, 0.27, 0.17);
      ctx.fillStyle = h.color;
      ctx.fillRect(-0.15, -0.15, 0.27, 0.025);
      ctx.fillStyle = "#0b0908";
      unitText(String(i + 1), -0.015, -0.055, 0.12);
      ctx.fillStyle = "#16110e";
      ctx.fillRect(-0.1, -0.18, 0.18, 0.035);

      // near legs
      const hind = leg(-0.27, 0.03, 0.0, false, coat);
      leg(0.25, 0.06, 0.5, true, coat);

      // jockey, crouched in the racing seat, steadier than the horse
      ctx.translate(0, -bob * 0.6);
      ctx.strokeStyle = "#ece9e0"; ctx.lineWidth = 0.06;
      ctx.beginPath(); ctx.moveTo(-0.02, -0.22); ctx.lineTo(0.11, -0.17); ctx.stroke(); // thigh
      ctx.strokeStyle = "#0e0c0b"; ctx.lineWidth = 0.05;
      ctx.beginPath(); ctx.moveTo(0.11, -0.17); ctx.lineTo(0.04, -0.07); ctx.stroke(); // boot
      ctx.strokeStyle = h.color; ctx.lineWidth = 0.13;
      ctx.beginPath(); ctx.moveTo(-0.03, -0.24); ctx.lineTo(0.15, -0.31); ctx.stroke(); // silks
      ctx.lineWidth = 0.045;
      const pump = still ? 0 : Math.sin(ph * TAU) * 0.025 * a;
      ctx.beginPath(); ctx.moveTo(0.14, -0.3); ctx.lineTo(0.3 + pump, -0.24); ctx.stroke(); // arm
      ctx.strokeStyle = "rgba(20,14,10,0.9)"; ctx.lineWidth = 0.008;
      ctx.beginPath(); ctx.moveTo(0.3 + pump, -0.24); ctx.lineTo(0.66, -0.28); ctx.stroke(); // reins
      // cap: the token's logo
      const cr = 0.072;
      ctx.fillStyle = h.color;
      ctx.beginPath(); ctx.arc(0.22, -0.37, cr + 0.012, 0, TAU); ctx.fill();
      const logo = LOGO_IMG[h.symbol];
      if (logo?.complete && logo.naturalWidth) {
        ctx.save();
        ctx.beginPath(); ctx.arc(0.22, -0.37, cr, 0, TAU); ctx.clip();
        ctx.fillStyle = "#0b0d0c"; ctx.fill();
        ctx.drawImage(logo, 0.22 - cr, -0.37 - cr, cr * 2, cr * 2);
        ctx.restore();
      } else {
        ctx.fillStyle = "#fff";
        unitText(h.silks, 0.22, -0.365, 0.07);
      }
      ctx.restore();
      return { hx: cx + hind.x * u, hy: ground };
    }

    // ── one starting stall, drawn over the horse inside it ──
    function stall(i: number, frontX: number, ground: number, u: number, open: number) {
      const top = ground - 0.9 * u, back = frontX - 1.2 * u;
      ctx.save();
      ctx.strokeStyle = "rgba(214,222,210,0.85)";
      ctx.lineWidth = Math.max(1.5, u * 0.03);
      ctx.beginPath();
      ctx.moveTo(back, ground); ctx.lineTo(back, top); ctx.lineTo(frontX, top); ctx.lineTo(frontX, ground);
      ctx.stroke();
      // padded rail along the side
      ctx.fillStyle = "rgba(31,90,53,0.9)";
      ctx.fillRect(back, top + 0.38 * u, frontX - back, 0.08 * u);
      // number plate on the top bar
      ctx.fillStyle = "#e9ece6";
      ctx.fillRect(frontX - 0.3 * u, top - 0.06 * u, 0.24 * u, 0.12 * u);
      ctx.fillStyle = "#0b0908";
      ctx.font = `700 ${Math.max(8, 0.1 * u)}px 'Geist Variable', sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), frontX - 0.18 * u, top + 0.005 * u);
      // front doors: two leaves that swing out at the gun
      const leaf = 0.5 * u * (1 - open);
      if (leaf > 1) {
        ctx.fillStyle = "rgba(31,90,53,0.95)";
        ctx.strokeStyle = "rgba(214,222,210,0.9)";
        ctx.lineWidth = Math.max(1, u * 0.015);
        for (const [y0, y1] of [[top + 0.05 * u, ground - 0.5 * u], [ground - 0.48 * u, ground - 0.04 * u]]) {
          ctx.fillRect(frontX, y0, Math.max(2, 0.06 * u), y1 - y0);
          for (let k = 1; k < 4; k++) {
            const yy = y0 + ((y1 - y0) * k) / 4;
            ctx.beginPath(); ctx.moveTo(frontX, yy); ctx.lineTo(frontX + leaf * 0.12, yy); ctx.stroke();
          }
        }
      }
      ctx.restore();
    }

    const draw = (ts: number) => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.05, (ts - last) / 1000); last = ts;
      const { race, ppm, history, phase } = f.current;
      const now = Date.now() / 1000;
      // hold the photo-finish print for a moment even when Solana settles instantly
      const hold = phase === "finished" && race.endTs > 0 && now - race.endTs < PHOTO_HOLD;
      const finished = phase === "finished" && race.status === "finished" && !hold;
      const done = phase === "finished" || phase === "cancelled";
      const inGates = phase === "gates" || (phase === "running" && now < race.startTs);
      const left = race.endTs - now;
      const sinceGun = now - race.startTs;
      const photo = (phase === "running" && left <= 0) || hold;
      const running = phase === "running" && !inGates && !photo;
      const slow = running && left < 4;
      const narrow = W < 640;

      // ── layout ──
      const skyH = Math.max(40, H * 0.2);
      const topRail = skyH + 6, bottomRail = H - 12;
      const turfTop = topRail + 2, turfH = bottomRail - turfTop;
      const depth = LINEUP.map((_, i) => 0.74 + 0.26 * (n > 1 ? i / (n - 1) : 1));
      const total = depth.reduce((s, v) => s + v, 0);
      let acc = 0;
      const ground = depth.map((d) => { acc += d; return turfTop + turfH * ((acc - d * 0.08) / total); });
      const unit = (turfH / total) * (narrow ? 1.35 : 1.5);
      const labelW = narrow ? 50 : 96;
      const leaderX = W * (narrow ? 0.74 : 0.78);
      const gateX = labelW + unit * (narrow ? 1.1 : 1.6);

      // ── motion state ──
      const targetV = running ? (slow ? 90 : 190) : 0;
      groundV = photo ? 0 : groundV + (targetV - groundV) * Math.min(1, dt * (running ? 1.6 : 0.9));
      groundOff += groundV * dt;
      const targetAmp = running ? 1 : 0;
      if (!photo) amp += (targetAmp - amp) * Math.min(1, dt * (done ? 0.7 : 3));
      if (reduce) amp = 0;

      // camera scale: spread between first and last, eased
      const lead = Math.max(...ppm), tail = Math.min(...ppm);
      const spread = Math.max(lead - tail, 40);
      const targetScale = (leaderX - labelW - unit * 1.2) / spread;
      scale = scale === 0 ? targetScale : scale + (targetScale - scale) * Math.min(1, dt * (slow ? 0.8 : 2.5));

      if (!reduce && left <= 0 && flashedFor !== race.id && phase === "running") { flash = 1; shake = 1; flashedFor = race.id; }
      flash = Math.max(0, flash - dt * 1.6);
      shake = Math.max(0, shake - dt * 2.5);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      const zoom = slow && !reduce ? 1 + (4 - left) * 0.014 : 1;
      const jx = shake > 0 ? (Math.random() - 0.5) * 7 * shake : 0;
      ctx.translate(W / 2 + jx, H / 2);
      ctx.scale(zoom, zoom);
      ctx.translate(-W / 2, -H / 2);
      // the photo-finish frame is printed in black and white
      ctx.filter = photo && !reduce ? "grayscale(1) contrast(1.2) brightness(1.08)" : "none";

      // ── grandstand ──
      if (stand) {
        const sw = 720, so = ((groundOff * 0.22) % sw + sw) % sw;
        for (let x = -so; x < W; x += sw) ctx.drawImage(stand, x, 0, sw, skyH);
      }
      // camera flashes, thicker in the final furlong and at the line
      const rate = reduce ? 0 : photo || (finished && now - race.endTs < 6) ? 22 : running && left < 10 ? 9 : running ? 2 : 0.6;
      if (Math.random() < rate * dt) flashes.push({ x: Math.random() * W, y: skyH * (0.5 + Math.random() * 0.45), life: 1 });
      for (let k = flashes.length - 1; k >= 0; k--) {
        const fl = flashes[k];
        fl.life -= dt * 5;
        if (fl.life <= 0) { flashes.splice(k, 1); continue; }
        const r = 2 + 10 * fl.life;
        const g = ctx.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, r);
        g.addColorStop(0, `rgba(255,255,250,${0.9 * fl.life})`); g.addColorStop(1, "rgba(255,255,250,0)");
        ctx.fillStyle = g; ctx.fillRect(fl.x - r, fl.y - r, r * 2, r * 2);
      }

      // ── turf: mown stripes scrolling past ──
      const turf = ctx.createLinearGradient(0, turfTop, 0, bottomRail);
      turf.addColorStop(0, "#0b2113"); turf.addColorStop(1, "#13361f");
      ctx.fillStyle = turf; ctx.fillRect(0, turfTop, W, turfH);
      const stripe = 74, so = ((groundOff % (stripe * 2)) + stripe * 2) % (stripe * 2);
      ctx.fillStyle = "rgba(255,255,255,0.028)";
      for (let x = -so - stripe; x < W + stripe; x += stripe * 2) {
        ctx.beginPath();
        ctx.moveTo(x, turfTop); ctx.lineTo(x + stripe, turfTop);
        ctx.lineTo(x + stripe + 26, bottomRail); ctx.lineTo(x + 26, bottomRail); ctx.fill();
      }
      // floodlight pools on the grass
      for (const lx of [0.18, 0.52, 0.86]) {
        const g = ctx.createRadialGradient(W * lx, turfTop - 30, 10, W * lx, turfTop + turfH * 0.4, turfH * 1.1);
        g.addColorStop(0, "rgba(255,248,225,0.09)"); g.addColorStop(1, "rgba(255,248,225,0)");
        ctx.fillStyle = g; ctx.fillRect(0, turfTop, W, turfH);
        // the lamp bank itself, up in the night sky
        const lxp = W * lx, ly = skyH * 0.14;
        const halo = ctx.createRadialGradient(lxp, ly, 0, lxp, ly, 26);
        halo.addColorStop(0, "rgba(255,250,235,0.35)"); halo.addColorStop(1, "rgba(255,250,235,0)");
        ctx.fillStyle = halo; ctx.fillRect(lxp - 26, ly - 26, 52, 52);
        ctx.fillStyle = "rgba(255,252,240,0.95)";
        for (let c = -2; c <= 2; c++) for (let r = 0; r < 2; r++) ctx.fillRect(lxp + c * 4 - 1.5, ly - 3 + r * 4, 3, 3);
      }

      // ── far rail with posts ──
      ctx.strokeStyle = "#e6e9e3"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(0, topRail - 7); ctx.lineTo(W, topRail - 7); ctx.stroke();
      ctx.lineWidth = 1.5;
      const po = ((groundOff * 0.85) % 46 + 46) % 46;
      for (let x = -po; x < W; x += 46) { ctx.beginPath(); ctx.moveTo(x, topRail - 7); ctx.lineTo(x, topRail + 1); ctx.stroke(); }

      // ── furlong poles and the winning post (6 furlongs, one every 10 s of a 60 s race) ──
      const lineAt = (secsLeft: number) => leaderX + (secsLeft / race.raceSecs) * W * 3.2;
      const finishX = done || photo ? leaderX : lineAt(Math.max(0, left));
      if (!done && !photo && !inGates) {
        for (let k = 1; k <= 5; k++) {
          const x = lineAt(left - (k * race.raceSecs) / 6);
          if (x < labelW || x > W + 20) continue;
          ctx.fillStyle = "#e6e9e3"; ctx.fillRect(x - 1.5, topRail - 34, 3, 28);
          ctx.fillStyle = "#c4392f"; ctx.fillRect(x - 1.5, topRail - 34, 3, 9);
          ctx.font = "600 11px 'Geist Mono Variable', monospace";
          ctx.textAlign = "center"; ctx.textBaseline = "bottom";
          ctx.fillStyle = "rgba(236,238,233,0.8)"; ctx.fillText(`${k}F`, x, topRail - 37);
        }
      }
      if (!inGates && finishX < W + 30) {
        // the line across the turf
        ctx.fillStyle = "rgba(245,247,240,0.75)";
        ctx.fillRect(finishX - 1.5, turfTop, 3, turfH);
        // winning post: a red disc on a white pole
        ctx.fillStyle = "#e6e9e3"; ctx.fillRect(finishX - 2, topRail - 50, 4, 44);
        ctx.fillStyle = "#c4392f"; ctx.beginPath(); ctx.arc(finishX, topRail - 52, 9, 0, TAU); ctx.fill();
        ctx.strokeStyle = "#e6e9e3"; ctx.lineWidth = 2; ctx.stroke();
      }

      // ── the field, far lane first so nearer horses overlap ──
      const ranked = ppm.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p);
      const rankOf = (i: number) => ranked.findIndex((q) => q.i === i) + 1;
      const past = history.length ? history.find((p) => p.t >= now - 3) ?? history[0] : null;
      const doorOpen = inGates ? 0 : clamp(sinceGun / 0.35, 0, 1);
      const gateShift = inGates ? 0 : Math.max(0, sinceGun) * 210;
      const tags: { x: number; y: number; rank: number; shown: number; won: boolean }[] = [];

      for (let i = 0; i < n; i++) {
        const d = depth[i], u = unit * d, g = ground[i];
        // positions are noses
        let target = finished
          ? leaderX - (Math.max(...race.changePpm) - race.changePpm[i]) * scale
          : leaderX - (lead - ppm[i]) * scale;
        if (inGates) target = gateX;
        target = Math.max(target, labelW + u * 1.05);
        const breaking = !inGates && sinceGun < 2.5;
        const ease = reduce ? 1 : Math.min(1, dt * (breaking ? 1.8 : slow ? 2 : 5));
        pos[i] = Number.isNaN(pos[i]) ? target : pos[i] + (target - pos[i]) * ease;
        const noseX = pos[i];
        const cx = noseX - 0.74 * u;

        const vel = past ? (ppm[i] - past.ppm[i]) / Math.max(1, now - past.t) : 0;
        if (!photo) gait[i] += dt * (running ? 2.3 + clamp(vel * 0.04, -0.4, 1.0) : 2.3 * amp) * (slow ? 0.55 : 1);
        const won = finished && (race.winnerMask & (1 << i)) !== 0;
        const alpha = finished && !won ? 0.55 : phase === "cancelled" ? 0.5 : 1;

        if (won) {
          const spot = ctx.createRadialGradient(cx, g - u * 0.3, 0, cx, g - u * 0.3, u * 1.1);
          spot.addColorStop(0, "rgba(200,240,75,0.22)"); spot.addColorStop(1, "rgba(200,240,75,0)");
          ctx.fillStyle = spot; ctx.fillRect(cx - u * 1.2, g - u * 1.4, u * 2.4, u * 1.6);
          ctx.strokeStyle = ACCENT; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.ellipse(cx, g, 0.55 * u, 0.08 * u, 0, 0, TAU); ctx.stroke();
        }

        const hoof = horse(i, cx, g, u, gait[i], reduce ? 0 : amp, alpha, inGates);
        if (inGates || gateShift < W) stall(i, gateX + 0.06 * u - gateShift, g, u, doorOpen);

        // turf kicked up behind the hind hooves
        if (!reduce && running && Math.random() < 0.5) {
          bits.push({ x: hoof.hx, y: hoof.hy - 2, vx: -60 - Math.random() * 120, vy: -30 - Math.random() * 70, life: 0.7, color: Math.random() < 0.5 ? "#5e4a30" : "#2d4a2a", size: 1.5 + Math.random() * 2 * d });
        }

        tags.push({ x: noseX, y: g - u * 0.98, rank: rankOf(i), shown: finished ? race.changePpm[i] : ppm[i], won });
      }

      // turf clods
      for (let k = bits.length - 1; k >= 0; k--) {
        const b = bits[k];
        b.life -= dt; b.vy += 260 * dt; b.x += b.vx * dt; b.y += b.vy * dt;
        if (b.life <= 0) { bits.splice(k, 1); continue; }
        ctx.globalAlpha = Math.min(1, b.life * 2);
        ctx.fillStyle = b.color; ctx.fillRect(b.x, b.y, b.size, b.size);
      }
      ctx.globalAlpha = 1;

      // ── near rail, in front of the field ──
      ctx.strokeStyle = "#eef0ea"; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, bottomRail); ctx.lineTo(W, bottomRail); ctx.stroke();
      ctx.lineWidth = 2.5;
      const bo = ((groundOff * 1.15) % 64 + 64) % 64;
      for (let x = -bo; x < W; x += 64) { ctx.beginPath(); ctx.moveTo(x, bottomRail); ctx.lineTo(x, H); ctx.stroke(); }

      // ── move tags at each nose ──
      ctx.font = "600 11.5px 'Geist Mono Variable', monospace";
      ctx.textBaseline = "middle";
      for (const t of tags) {
        if (inGates || (narrow && t.rank > 3 && !t.won)) continue;
        const label = `${t.shown >= 0 ? "+" : ""}${(t.shown / 1e4).toFixed(3)}%`;
        const w = ctx.measureText(label).width + 12;
        const x = Math.min(t.x + 6, W - w - 4), y = t.y;
        ctx.fillStyle = "rgba(8,10,9,0.78)";
        ctx.beginPath(); ctx.roundRect(x, y - 9, w, 18, 9); ctx.fill();
        ctx.fillStyle = t.shown >= 0 ? ACCENT : "#ff6f61";
        ctx.textAlign = "left";
        ctx.fillText(label, x + 6, y + 0.5);
        if (t.rank === 1 && running) {
          ctx.fillStyle = ACCENT;
          ctx.beginPath(); ctx.moveTo(x - 7, y - 4); ctx.lineTo(x - 1, y); ctx.lineTo(x - 7, y + 4); ctx.fill();
        }
      }

      // ── photo-finish strip ──
      if (photo) {
        ctx.fillStyle = "rgba(245,247,240,0.95)";
        ctx.fillRect(finishX - 1, turfTop, 2, turfH);
        ctx.fillStyle = "rgba(8,10,9,0.85)";
        ctx.fillRect(0, bottomRail - 22, W, 22);
        ctx.fillStyle = "rgba(245,247,240,0.9)";
        for (let x = 0; x < W; x += 10) ctx.fillRect(x, bottomRail - 22, 1, x % 50 === 0 ? 8 : 4);
        ctx.font = "600 11px 'Geist Mono Variable', monospace";
        ctx.textAlign = "left"; ctx.textBaseline = "middle";
        ctx.fillText(`PHOTO FINISH   RACE ${race.id}   ${race.raceSecs.toFixed(2)}s`, labelW + 10, bottomRail - 9);
      }
      ctx.filter = "none";

      // ── position board, fixed on the left ──
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const board = ctx.createLinearGradient(0, 0, labelW + 24, 0);
      board.addColorStop(0, "rgba(7,9,8,0.92)"); board.addColorStop(0.78, "rgba(7,9,8,0.75)"); board.addColorStop(1, "rgba(7,9,8,0)");
      ctx.fillStyle = board; ctx.fillRect(0, turfTop, labelW + 24, turfH);
      for (let i = 0; i < n; i++) {
        const h = LINEUP[i], y = ground[i] - unit * depth[i] * 0.42;
        const rank = rankOf(i);
        const won = finished && (race.winnerMask & (1 << i)) !== 0;
        ctx.globalAlpha = finished && !won ? 0.5 : 1;
        ctx.fillStyle = h.color;
        ctx.beginPath(); ctx.roundRect(6, y - 10, 20, 20, 4); ctx.fill();
        ctx.fillStyle = "#0b0908";
        ctx.font = "700 12px 'Geist Variable', sans-serif";
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1), 16, y + 0.5);
        ctx.textAlign = "left";
        if (!narrow) {
          ctx.fillStyle = "#eceee9";
          ctx.font = "600 13px 'Geist Variable', sans-serif";
          ctx.fillText(h.symbol, 32, y - 5);
          ctx.fillStyle = won ? ACCENT : "rgba(236,238,233,0.5)";
          ctx.font = "500 11px 'Geist Mono Variable', monospace";
          ctx.fillText(inGates ? `stall ${i + 1}` : won ? "winner" : `P${rank}`, 32, y + 9);
        } else if (!inGates) {
          ctx.fillStyle = won ? ACCENT : "rgba(236,238,233,0.6)";
          ctx.font = "500 10px 'Geist Mono Variable', monospace";
          ctx.fillText(won ? "1st" : `P${rank}`, 29, y + 0.5);
        }
        ctx.globalAlpha = 1;
      }

      // slow-motion vignette in the last strides, white flash at the line
      if (slow && !reduce) {
        const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, W * 0.7);
        v.addColorStop(0, "transparent");
        v.addColorStop(1, `rgba(0,0,0,${0.13 * (4 - left)})`);
        ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
      }
      if (flash > 0) { ctx.fillStyle = `rgba(245,247,240,${flash * 0.85})`; ctx.fillRect(0, 0, W, H); }
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, []);

  return <canvas ref={canvas} className="race-canvas" style={{ height: h }} aria-label="Live race track" role="img" />;
}
