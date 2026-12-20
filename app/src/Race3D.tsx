// The race as a live TV broadcast of a floodlit night meeting, in 3D.
// The field runs a real straight: at the gun it leaves the stalls at 16 m/s, so a 60 s race is
// about 4.7 furlongs and the leader in % move hits the winning post exactly when the race ends.
// The gaps behind the leader are the real gaps in % move, rescaled to the field's spread.
// A director cuts between broadcast cameras (stalls, head-on, tracking, rail, helicopter),
// switches to the photo-finish camera on the line, freezes the print in black and white while
// Solana settles, then circles the winner as the field pulls up.
// Horse model: three.js example "Horse.glb" (from ro.me, three.js repo, MIT).
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Lensflare, LensflareElement } from "three/addons/objects/Lensflare.js";
import { LINEUP, TRACK } from "../../client/derby";
import { LOGO, LOGO_IMG } from "./ui";
import { PHOTO_HOLD, type RaceFrame } from "./raceShared";

const V = 16;              // field speed, m/s
const RAMP = 2;            // seconds to reach full speed out of the stalls
const LANE = 1.75;         // lane width, m
const GAP = 9;             // metres from first to last at full spread
const FURLONG = 201.17;
const GAIT = 2.4;          // gallop clip speed at full pace
const PULL_UP = 3.5;       // seconds to pull up after the line
const SCALE = 0.0075;      // model units to metres (body about 2.4 m)
const COATS: [number, number, number][] = [[1, 1, 1], [0.55, 0.45, 0.4], [1.3, 1.08, 0.92], [0.38, 0.33, 0.32], [1.7, 1.62, 1.6], [0.9, 0.62, 0.45]];
const TAU = Math.PI * 2;
const REPLAY = 1.0;        // seconds of the run-in replayed in slow motion at the line
const SLOMO = 0.45;
const lengths = (m: number) => { const l = m / 2.4; return l < 0.15 ? "a nose" : l < 0.35 ? "a head" : l < 0.6 ? "a neck" : `${(Math.round(l * 4) / 4).toString().replace(".25", "¼").replace(".5", "½").replace(".75", "¾")} length${l >= 1.125 ? "s" : ""}`; };

const dist = (t: number) => (t <= 0 ? 0 : t < RAMP ? (V * t * t) / (2 * RAMP) : V * (t - RAMP / 2));
const laneZ = (i: number) => 1.3 + i * LANE;
const pct = (ppm: number) => `${ppm >= 0 ? "+" : ""}${(ppm / 1e4).toFixed(3)}%`;

function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Two triangles from four corners: a/b along the bottom, c/d along the top. */
function quad(a: number[], b: number[], c: number[], d: number[], mat: THREE.Material, rx = 1) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([...a, ...b, ...c, ...c, ...b, ...d], 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, rx, 0, 0, 1, 0, 1, rx, 0, rx, 1], 2));
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

function label(text: string, w: number, h: number, bg: string, fg: string, font: string) {
  return tex(w, h, (g) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = font; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, w / 2, h / 2 + 2);
  });
}

function drawLogo(g: CanvasRenderingContext2D, sym: string, x: number, y: number, r: number) {
  const im = LOGO_IMG[sym];
  g.save();
  g.beginPath(); g.arc(x, y, r, 0, TAU); g.closePath();
  g.fillStyle = "#0d0f10"; g.fill();
  if (im && im.complete && im.naturalWidth) { g.clip(); g.drawImage(im, x - r, y - r, r * 2, r * 2); }
  else { g.fillStyle = "#fff"; g.font = `700 ${r}px sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(sym.slice(0, 2), x, y); }
  g.restore();
}

export default function Race3D({ frame, onFail }: { frame: RaceFrame; onFail: () => void }) {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const tags = useRef<(HTMLDivElement | null)[]>([]);
  const distEl = useRef<HTMLSpanElement>(null);
  const clockEl = useRef<HTMLElement>(null);
  const shotEl = useRef<HTMLDivElement>(null);
  const photoEl = useRef<HTMLDivElement>(null);
  const gunEl = useRef<HTMLDivElement>(null);
  const trackEl = useRef<HTMLDivElement>(null);
  const lowerEl = useRef<HTMLDivElement>(null);
  const f = useRef(frame);
  f.current = frame;
  const fail = useRef(onFail);
  fail.current = onFail;
  const narrow = typeof window !== "undefined" && window.innerWidth < 640;

  useEffect(() => {
    const canvas = cv.current!, box = wrap.current!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const n = LINEUP.length;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    } catch { fail.current(); return; }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x05070b);
    scene.fog = new THREE.Fog(0x070a0f, 60, 340);
    const camera = new THREE.PerspectiveCamera(40, 2, 0.1, 2500);

    const XF = dist(f.current.race.raceSecs || 60);   // the winning post
    const outerZ = laneZ(n - 1) + LANE / 2 + 0.45;      // outside rail
    const midZ = (laneZ(0) + laneZ(n - 1)) / 2;
    const standFrom = XF - 380, standTo = XF + 120;

    // ── light ──
    scene.add(new THREE.HemisphereLight(0x9fb4ff, 0x0b1a0e, 0.6));
    const key = new THREE.DirectionalLight(0xfff0d8, 2.6);
    key.castShadow = true;
    key.shadow.mapSize.set(narrow ? 1024 : 2048, narrow ? 1024 : 2048);
    Object.assign(key.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 1, far: 120 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.03;
    scene.add(key, key.target);
    const fill = new THREE.DirectionalLight(0x8fb0ff, 0.7);
    scene.add(fill, fill.target);
    const spot = new THREE.SpotLight(0xe6ff9c, 0, 30, 0.32, 0.6, 1.2);
    scene.add(spot, spot.target);

    // ── turf, cross-mown in 12 m stripes ──
    const turf = tex(256, 256, (g) => {
      g.fillStyle = "#1a4224"; g.fillRect(0, 0, 256, 256);
      g.fillStyle = "#22522f"; g.fillRect(0, 0, 128, 256);
      for (let k = 0; k < 4000; k++) {
        g.fillStyle = Math.random() < 0.5 ? `rgba(0,0,0,${Math.random() * 0.14})` : `rgba(150,200,110,${Math.random() * 0.08})`;
        g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
      }
    });
    turf.wrapS = turf.wrapT = THREE.RepeatWrapping;
    turf.repeat.set(4000 / 24, 1200 / 24);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 1200), new THREE.MeshStandardMaterial({ map: turf, roughness: 0.95 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(XF - 400, 0, 0);
    ground.receiveShadow = true;
    scene.add(ground);
    // the racing strip, a touch brighter where it has been watered
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(4000, outerZ + 0.6),
      new THREE.MeshStandardMaterial({ map: turf, color: 0xb9d9a8, roughness: 0.85, transparent: true, opacity: 0.35 }));
    strip.rotation.x = -Math.PI / 2;
    strip.position.set(XF - 400, 0.005, outerZ / 2);
    strip.receiveShadow = true;
    scene.add(strip);

    // ── running rails ──
    const railMat = new THREE.MeshStandardMaterial({ color: 0xf1f3ee, roughness: 0.35, emissive: 0x2a2c2a });
    const rx0 = -90, rx1 = XF + 400, step = 2.5, count = Math.ceil((rx1 - rx0) / step);
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 1, 0.07), railMat, count * 2);
    const m4 = new THREE.Matrix4();
    for (let k = 0; k < count; k++) {
      posts.setMatrixAt(k, m4.makeTranslation(rx0 + k * step, 0.5, 0));
      posts.setMatrixAt(count + k, m4.makeTranslation(rx0 + k * step, 0.5, outerZ));
    }
    scene.add(posts);
    for (const z of [0, outerZ]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(rx1 - rx0, 0.1, 0.14), railMat);
      rail.position.set((rx0 + rx1) / 2, 1.02, z);
      rail.castShadow = true;
      scene.add(rail);
    }

    // ── grandstand along the run-in ──
    const crowd = tex(512, 256, (g) => {
      g.fillStyle = "#0b0e12"; g.fillRect(0, 0, 512, 256);
      const pal = ["#e9ece6", "#c8f04b", "#ff6f61", "#7aa2ff", "#f5c451", "#b8b2a7", "#d96bd0", "#5fd1c1", "#2c3440"];
      for (let row = 0; row < 32; row++) {
        for (let x = (row % 2) * 4; x < 512; x += 8) {
          if (Math.random() < 0.16) continue;
          const y = row * 8 + 3;
          g.globalAlpha = 0.28 + Math.random() * 0.42;
          g.fillStyle = pal[Math.floor(Math.random() * pal.length)];
          g.fillRect(x + Math.random() * 2, y, 5, 5);
          g.fillStyle = "#d9b99a";
          g.fillRect(x + 1.5 + Math.random(), y - 2.5, 2.5, 2.5);
        }
      }
      g.globalAlpha = 1;
    });
    crowd.wrapS = THREE.RepeatWrapping;
    const standLen = standTo - standFrom;
    const sz = outerZ + 9.4;
    const tierMat = new THREE.MeshStandardMaterial({ map: crowd, emissive: 0xffffff, emissiveMap: crowd, emissiveIntensity: 0.2, roughness: 1, side: THREE.DoubleSide });
    scene.add(quad([standFrom, 1.4, sz], [standTo, 1.4, sz], [standFrom, 15, sz + 18.6], [standTo, 15, sz + 18.6], tierMat, standLen / 30));
    const apron = new THREE.Mesh(new THREE.PlaneGeometry(standLen, 9), new THREE.MeshStandardMaterial({ color: 0x2a2e31, roughness: 0.9 }));
    apron.rotation.x = -Math.PI / 2;
    apron.position.set((standFrom + standTo) / 2, 0.02, outerZ + 4.8);
    apron.receiveShadow = true;
    scene.add(apron);
    const add = (geo: THREE.BufferGeometry, color: number, x: number, y: number, z: number, emissive = 0, ei = 1) => {
      const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.7, emissive, emissiveIntensity: ei }));
      m.position.set(x, y, z);
      scene.add(m);
      return m;
    };
    const smid = (standFrom + standTo) / 2;
    add(new THREE.BoxGeometry(standLen, 1.4, 0.3), 0xd8dcd5, smid, 0.7, sz - 0.2);
    add(new THREE.BoxGeometry(standLen, 26, 1), 0x0e1115, smid, 13, sz + 19.4);
    add(new THREE.BoxGeometry(standLen + 4, 0.6, 24), 0x14171b, smid, 21.5, sz + 8);
    add(new THREE.BoxGeometry(standLen + 4, 1.8, 0.4), 0x0c0e11, smid, 20.6, sz - 3.6);
    add(new THREE.BoxGeometry(standLen + 4, 0.16, 0.5), 0xfffbe8, smid, 19.6, sz - 3.4, 0xfffbe8, 2.2);
    for (let x = standFrom; x <= standTo; x += 25) add(new THREE.BoxGeometry(0.4, 20, 0.4), 0x1b1f24, x, 10, sz - 3.2);
    const fascia = tex(1024, 64, (g) => {
      g.fillStyle = "#0c0e11"; g.fillRect(0, 0, 1024, 64);
      g.font = "800 34px 'Geist Variable', sans-serif"; g.textBaseline = "middle";
      g.fillStyle = "#c8f04b"; g.fillText("TREMOR", 40, 34);
      g.fillStyle = "#e9ece6"; g.fillText("RACE THE MARKET", 260, 34);
      g.fillStyle = "#c8f04b"; g.fillText("TREMOR", 560, 34);
      g.fillStyle = "#e9ece6"; g.fillText("SETTLED ON SOLANA", 780, 34);
    });
    fascia.wrapS = THREE.RepeatWrapping;
    scene.add(quad([standFrom, 19.75, sz - 3.85], [standTo, 19.75, sz - 3.85], [standFrom, 21.4, sz - 3.85], [standTo, 21.4, sz - 3.85],
      new THREE.MeshBasicMaterial({ map: fascia, side: THREE.DoubleSide }), standLen / 60));
    // big screen past the post
    const screen = tex(512, 192, (g) => {
      g.fillStyle = "#07090b"; g.fillRect(0, 0, 512, 192);
      g.strokeStyle = "#c8f04b"; g.lineWidth = 8;
      g.beginPath();
      [[40, 96], [120, 96], [150, 40], [190, 150], [225, 70], [255, 96], [300, 96]].forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
      g.fillStyle = "#e9ece6"; g.font = "800 64px 'Geist Variable', sans-serif"; g.textBaseline = "middle";
      g.fillText("Tremor", 318, 100);
    });
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(20, 7.5), new THREE.MeshBasicMaterial({ map: screen, side: THREE.DoubleSide }));
    scr.position.set(standTo + 30, 13, sz + 6);
    scene.add(scr);
    add(new THREE.BoxGeometry(21, 8.5, 0.6), 0x111418, standTo + 30, 13, sz + 6.4);
    add(new THREE.BoxGeometry(0.8, 9, 0.8), 0x1b1f24, standTo + 30, 4.5, sz + 6.6);

    // hedge and trees along the back straight
    const trees = new THREE.InstancedMesh(new THREE.ConeGeometry(2.6, 9, 7), new THREE.MeshStandardMaterial({ color: 0x0d2414, roughness: 1, flatShading: true }), 420);
    let tcount = 0;
    for (let x = rx0; x < rx1 && tcount < 420; x += 7) {
      if (x > standFrom - 6 && x < standTo + 45) continue;
      const s = 0.55 + Math.random() * 0.5;
      m4.compose(new THREE.Vector3(x + Math.random() * 3, 4.5 * s, outerZ + 34 + Math.random() * 16), new THREE.Quaternion(), new THREE.Vector3(s, s, s));
      trees.setMatrixAt(tcount++, m4);
    }
    trees.count = tcount;
    scene.add(trees);

    // floodlight towers
    const glow = tex(128, 128, (g) => {
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.25, "rgba(255,248,225,0.5)"); r.addColorStop(1, "rgba(255,248,225,0)");
      g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    });
    const glowMat = new THREE.SpriteMaterial({ map: glow, color: 0xfff2d6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true, opacity: 0.9 });
    for (let x = -60; x < rx1; x += 150) {
      for (const z of [-26, outerZ + 42]) {
        add(new THREE.CylinderGeometry(0.22, 0.35, 32, 8), 0x22272d, x, 16, z);
        add(new THREE.BoxGeometry(4.5, 2.2, 0.6), 0xfffbe8, x, 32.5, z, 0xfffbe8, 1.8);
        const sp = new THREE.Sprite(glowMat);
        sp.position.set(x, 32.5, z + (z < 0 ? 0.5 : -0.5));
        sp.scale.setScalar(22);
        scene.add(sp);
        if (!narrow && x > standFrom - 160 && x < standTo + 160) {
          const lf = new Lensflare();
          lf.addElement(new LensflareElement(glow, 170, 0, new THREE.Color(0xfff2d6)));
          lf.addElement(new LensflareElement(glow, 26, 0.4, new THREE.Color(0x1d2a3a)));
          lf.addElement(new LensflareElement(glow, 44, 0.65, new THREE.Color(0x26320f)));
          lf.addElement(new LensflareElement(glow, 70, 0.9, new THREE.Color(0x2a2016)));
          lf.position.set(x, 32.5, z + (z < 0 ? 0.6 : -0.6));
          scene.add(lf);
        }
      }
    }

    // stars
    const starPos: number[] = [];
    for (let k = 0; k < 600; k++) {
      const a = Math.random() * TAU, e = 0.08 + Math.random() * 1.3;
      starPos.push(Math.cos(a) * Math.cos(e) * 1800, Math.sin(e) * 1800, Math.sin(a) * Math.cos(e) * 1800);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.Float32BufferAttribute(starPos, 3));
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, color: 0xcfd8ff, fog: false, transparent: true, opacity: 0.75 }));
    scene.add(stars);

    // ── winning post, judge's box, finish line ──
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.2, outerZ + 0.8), new THREE.MeshBasicMaterial({ color: 0xf6f7f2 }));
    line.rotation.x = -Math.PI / 2;
    line.position.set(XF, 0.02, outerZ / 2);
    scene.add(line);
    add(new THREE.CylinderGeometry(0.06, 0.06, 3.8, 10), 0xf4f5f0, XF, 1.9, outerZ + 0.55);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.5, 32), new THREE.MeshStandardMaterial({ color: 0xd8262c, emissive: 0x5a0a0c, side: THREE.DoubleSide }));
    disc.position.set(XF, 3.9, outerZ + 0.55);
    scene.add(disc);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.6, 32), new THREE.MeshBasicMaterial({ color: 0xf4f5f0, side: THREE.DoubleSide }));
    ring.position.copy(disc.position);
    scene.add(ring);
    add(new THREE.CylinderGeometry(0.08, 0.08, 2.6, 8), 0xf4f5f0, XF, 1.3, -0.9);
    add(new THREE.BoxGeometry(1, 1.4, 1), 0xf4f5f0, XF, 3.2, -0.9);

    // furlong poles
    for (let k = 1; k <= 5; k++) {
      const x = XF - k * FURLONG;
      if (x < 15) break;
      const stripes = tex(16, 128, (g) => { for (let s = 0; s < 8; s++) { g.fillStyle = s % 2 ? "#f4f5f0" : "#d8262c"; g.fillRect(0, s * 16, 16, 16); } });
      for (const z of [-0.4, outerZ + 0.4]) {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.6, 8), new THREE.MeshStandardMaterial({ map: stripes }));
        pole.position.set(x, 1.3, z);
        scene.add(pole);
        const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.6),
          new THREE.MeshBasicMaterial({ map: label(`${k}F`, 96, 64, "#d8262c", "#ffffff", "800 40px sans-serif"), side: THREE.DoubleSide }));
        plate.position.set(x, 2.85, z);
        scene.add(plate);
      }
    }

    // ── starting stalls ──
    const gateMat = new THREE.MeshStandardMaterial({ color: 0x1f6a3d, roughness: 0.5 });
    const padMat = new THREE.MeshStandardMaterial({ color: 0x174d2d, roughness: 0.8 });
    const doorMat = new THREE.MeshStandardMaterial({ color: 0xdfe4dc, roughness: 0.4 });
    const stalls = new THREE.Group();
    const gz0 = laneZ(0) - LANE / 2, gz1 = laneZ(n - 1) + LANE / 2;
    for (let k = 0; k <= n; k++) {
      const z = gz0 + k * LANE;
      const panel = new THREE.Mesh(new THREE.BoxGeometry(2.7, 1.5, 0.1), padMat);
      panel.position.set(0, 0.95, z); panel.castShadow = true;
      stalls.add(panel);
      for (const x of [-1.35, 1.35]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.5, 0.12), gateMat);
        p.position.set(x, 1.25, z);
        stalls.add(p);
      }
    }
    for (const x of [-1.35, 1.35]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, gz1 - gz0 + 0.3), gateMat);
      beam.position.set(x, 2.45, (gz0 + gz1) / 2);
      stalls.add(beam);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.08, gz1 - gz0 + 0.4), gateMat);
    roof.position.set(0, 2.62, (gz0 + gz1) / 2);
    roof.castShadow = true;
    stalls.add(roof);
    const doors: { mesh: THREE.Object3D; dir: number }[] = [];
    for (let i = 0; i < n; i++) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.36), new THREE.MeshBasicMaterial({ map: label(String(i + 1), 64, 48, "#0d0f10", "#ffffff", "800 34px sans-serif"), side: THREE.DoubleSide }));
      plate.position.set(1.44, 2.45, laneZ(i));
      plate.rotation.y = Math.PI / 2;
      stalls.add(plate);
      for (const side of [-1, 1]) {
        const hinge = new THREE.Group();
        hinge.position.set(1.4, 0, laneZ(i) + (side * LANE) / 2);
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.3, LANE / 2 - 0.08), doorMat);
        leaf.position.set(0, 0.95, (-side * (LANE / 2 - 0.08)) / 2);
        leaf.castShadow = true;
        hinge.add(leaf);
        stalls.add(hinge);
        doors.push({ mesh: hinge, dir: side });
      }
    }
    stalls.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).castShadow = true; });
    scene.add(stalls);

    // ── turf kicked up behind the field ──
    const CLODS = 500;
    const clodPos = new Float32Array(CLODS * 3).fill(-100);
    const clodVel = new Float32Array(CLODS * 3);
    const clodLife = new Float32Array(CLODS);
    let clodNext = 0;
    const clodGeo = new THREE.BufferGeometry();
    clodGeo.setAttribute("position", new THREE.BufferAttribute(clodPos, 3));
    const clods = new THREE.Points(clodGeo, new THREE.PointsMaterial({ color: 0x3b2c1c, size: 0.07, sizeAttenuation: true }));
    clods.frustumCulled = false;
    scene.add(clods);
    const DUST = 260;
    const dustPos = new Float32Array(DUST * 3).fill(-100);
    const dustCol = new Float32Array(DUST * 3);
    const dustLife = new Float32Array(DUST);
    let dustNext = 0;
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPos, 3));
    dustGeo.setAttribute("color", new THREE.BufferAttribute(dustCol, 3));
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ map: glow, size: 0.7, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    dust.frustumCulled = false;
    scene.add(dust);

    // ── camera flashes in the stand ──
    const flashMat = new THREE.SpriteMaterial({ map: glow, color: 0xffffff, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    const flashes = Array.from({ length: 36 }, () => {
      const s = new THREE.Sprite(flashMat.clone());
      s.visible = false;
      scene.add(s);
      return { s, life: 0 };
    });

    // ── the runners ──
    type Runner = { root: THREE.Group; mixer: THREE.AnimationMixer; action: THREE.AnimationAction; jockey: THREE.Group; arms: THREE.Mesh[]; whip: THREE.Group; off: number };
    const runners: Runner[] = [];
    let clipDur = 1;
    const loader = new GLTFLoader();
    let disposed = false;
    loader.load("/models/horse.glb", (gltf) => {
      if (disposed) return;
      let base: THREE.Mesh | null = null;
      gltf.scene.traverse((o) => { if (!base && (o as THREE.Mesh).isMesh) base = o as THREE.Mesh; });
      const clip = gltf.animations[0];
      if (!base || !clip) { fail.current(); return; }
      const src: THREE.Mesh = base;
      clipDur = clip.duration;
      LINEUP.forEach((h, i) => {
        const root = new THREE.Group();
        root.rotation.y = Math.PI / 2;
        root.position.set(0, 0, laneZ(i));
        const [r, g, b] = COATS[i % COATS.length];
        const mesh = new THREE.Mesh(src.geometry, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.7, metalness: 0.05, color: new THREE.Color(r, g, b) }));
        mesh.name = src.name;
        mesh.scale.setScalar(SCALE);
        mesh.castShadow = true;
        root.add(mesh);
        const mixer = new THREE.AnimationMixer(mesh);
        const action = mixer.clipAction(clip);
        action.play();
        mixer.setTime((i * 0.37) % clip.duration);

        // jockey in the token's silks, its logo on the cap
        const silk = new THREE.MeshStandardMaterial({ color: h.color, roughness: 0.45 });
        const white = new THREE.MeshStandardMaterial({ color: 0xe9e5da, roughness: 0.8 });
        const boot = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.5 });
        const capTex = tex(256, 128, (g) => {
          g.fillStyle = h.color; g.fillRect(0, 0, 256, 128);
          drawLogo(g, h.symbol, 128, 64, 40); drawLogo(g, h.symbol, 0, 64, 40); drawLogo(g, h.symbol, 256, 64, 40);
        });
        const im = LOGO_IMG[h.symbol];
        if (im && !im.complete) im.addEventListener("load", () => {
          const g = (capTex.image as HTMLCanvasElement).getContext("2d")!;
          drawLogo(g, h.symbol, 128, 64, 40); drawLogo(g, h.symbol, 0, 64, 40); drawLogo(g, h.symbol, 256, 64, 40);
          capTex.needsUpdate = true;
        }, { once: true });
        const jockey = new THREE.Group();
        const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, rx = 0) => {
          const p = new THREE.Mesh(geo, mat);
          p.position.set(x, y, z); p.rotation.x = rx; p.castShadow = true;
          jockey.add(p);
          return p;
        };
        part(new THREE.CapsuleGeometry(0.15, 0.32, 4, 10), silk, 0, 1.44, 0.0, 1.1);
        part(new THREE.SphereGeometry(0.125, 20, 14), new THREE.MeshStandardMaterial({ map: capTex, roughness: 0.35 }), 0, 1.64, 0.24);
        part(new THREE.BoxGeometry(0.16, 0.03, 0.1), boot, 0, 1.62, 0.37);
        const arms: THREE.Mesh[] = [];
        for (const s of [-1, 1]) {
          part(new THREE.CapsuleGeometry(0.06, 0.24, 4, 8), white, s * 0.17, 1.27, 0.02, 1.35);
          part(new THREE.CapsuleGeometry(0.05, 0.2, 4, 8), boot, s * 0.2, 1.12, 0.12, 0.3);
          arms.push(part(new THREE.CapsuleGeometry(0.045, 0.26, 4, 8), silk, s * 0.13, 1.47, 0.3, 1.95));
          part(new THREE.SphereGeometry(0.035, 8, 6), white, s * 0.12, 1.37, 0.43);
        }
        // the whip, carried down until the final furlong
        const whip = new THREE.Group();
        whip.position.set(0.15, 1.38, 0.42);
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.62, 5), boot);
        stick.position.y = 0.3;
        whip.add(stick);
        whip.rotation.x = 2.6;
        jockey.add(whip);
        root.add(jockey);
        // tack: saddle, girth, reins, and blinkers in the silks colour
        const leather = new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.55 });
        const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.07, 0.44), leather);
        saddle.position.set(0, 1.075, -0.08); saddle.castShadow = true;
        root.add(saddle);
        const girth = new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.018, 4, 18), leather);
        girth.position.set(0, 0.86, -0.02); girth.rotation.y = Math.PI / 2; girth.scale.set(1, 1.15, 1);
        root.add(girth);
        const reins = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(-0.12, 1.37, 0.43), new THREE.Vector3(-0.07, 1.2, 0.8), new THREE.Vector3(-0.06, 1.12, 0.97),
          new THREE.Vector3(0.06, 1.12, 0.97), new THREE.Vector3(0.07, 1.2, 0.8), new THREE.Vector3(0.12, 1.37, 0.43),
        ]);
        root.add(new THREE.Line(reins, new THREE.LineBasicMaterial({ color: 0x3a2414 })));
        for (const s of [-1, 1]) {
          const cup = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 6, 0, Math.PI), silk);
          cup.position.set(s * 0.085, 1.3, 0.84); cup.rotation.y = s * Math.PI / 2;
          root.add(cup);
        }
        // saddle cloth with the number, both sides
        const cloth = tex(128, 96, (g) => {
          g.fillStyle = "#f4f5f0"; g.fillRect(0, 0, 128, 96);
          g.fillStyle = h.color; g.fillRect(0, 0, 128, 18);
          g.fillStyle = "#111"; g.font = "800 60px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
          g.fillText(String(i + 1), 64, 60);
        });
        for (const s of [-1, 1]) {
          const c = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.33), new THREE.MeshStandardMaterial({ map: cloth, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }));
          c.position.set(s * 0.245, 1.0, -0.12);
          c.rotation.y = (s * Math.PI) / 2;
          root.add(c);
        }
        scene.add(root);
        runners.push({ root, mixer, action, jockey, arms, whip, off: 0 });
      });
    }, undefined, () => { if (!disposed) fail.current(); });

    // ── winner ring ──
    const winRing = new THREE.Mesh(new THREE.RingGeometry(1.0, 1.18, 48), new THREE.MeshBasicMaterial({ color: 0xc8f04b, transparent: true, opacity: 0, side: THREE.DoubleSide }));
    winRing.rotation.x = -Math.PI / 2;
    winRing.position.y = 0.03;
    scene.add(winRing);

    // ── size ──
    let W = 1, H = 1;
    const resize = () => {
      const r = box.getBoundingClientRect();
      W = Math.max(1, r.width); H = Math.max(1, r.height);
      renderer.setSize(W, H, false);
      camera.aspect = W / H;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(box);

    // ── the director ──
    let shot = "", cut = true, photoT0 = 0, lowerUntil = 0, swayT = 0;
    const v3 = new THREE.Vector3(), look = new THREE.Vector3();
    const camGoal = new THREE.Vector3(), lookGoal = new THREE.Vector3();
    let fovGoal = 40;
    const set = (id: string, name: string, px: number, py: number, pz: number, lx: number, ly: number, lz: number, fov: number) => {
      camGoal.set(px, py, pz);
      lookGoal.set(lx, ly, lz);
      fovGoal = fov;
      if (id !== shot) { shot = id; cut = true; if (shotEl.current) shotEl.current.textContent = name; }
    };

    let raf = 0, last = performance.now();
    const draw = (ts: number) => {
      raf = requestAnimationFrame(draw);
      const dt = Math.min(0.05, (ts - last) / 1000); last = ts;
      const { race, ppm, phase } = f.current;
      const now = Date.now() / 1000;
      const hold = phase === "finished" && race.endTs > 0 && now - race.endTs < PHOTO_HOLD;
      const inGates = phase === "gates" || phase === "betting" || (phase === "running" && now < race.startTs);
      const left = race.endTs - now;
      const sinceGun = now - race.startTs;
      const photo = (phase === "running" && left <= 0) || hold;
      const running = phase === "running" && !inGates && left > 0;
      const after = phase === "finished" && !hold;

      // where the field is
      let fx = 0, speed = 0;
      if (running) { fx = dist(sinceGun); speed = sinceGun < RAMP ? (V * sinceGun) / RAMP : V; }
      else if (photo) {
        if (!photoT0) photoT0 = now;
        const r = reduce ? REPLAY : Math.min(REPLAY, (now - photoT0) * SLOMO);
        fx = XF - V * REPLAY + V * r;
        speed = r < REPLAY ? V * SLOMO : 0;
      }
      else if (after) {
        const u = Math.max(0, now - race.endTs - PHOTO_HOLD);
        fx = XF + V * PULL_UP * (1 - Math.exp(-u / PULL_UP));
        speed = V * Math.exp(-u / PULL_UP);
      }
      if (!photo) photoT0 = 0;
      const replaying = photo && speed > 0;
      const frozen = photo && !replaying;
      const drive = running ? Math.min(1, Math.max(0, (14 - left) / 4)) : replaying ? 1 : 0;

      const vals = LINEUP.map((_, i) => ppm[i] ?? 0);
      const lead = Math.max(...vals), tail = Math.min(...vals);
      const spread = Math.max(lead - tail, 60);
      const order = vals.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).map((p) => p[1]);
      const winners = LINEUP.map((_, i) => i).filter((i) => race.winnerMask & (1 << i));
      const star = after && winners.length ? winners[0] : order[0];

      runners.forEach((r, i) => {
        const target = inGates || phase === "cancelled" ? 0 : (-(lead - vals[i]) / spread) * GAP;
        if (!photo) r.off += (target - r.off) * Math.min(1, dt * 2.2);
        const slow = replaying ? SLOMO : 1;
        r.root.position.x = fx + r.off;
        const pace = replaying ? 1 : speed / V;
        if (!frozen) r.mixer.update(dt * slow * (reduce ? 0 : GAIT * (1 + 0.15 * drive) * Math.max(pace, inGates ? 0 : 0.12)));
        const ph = (r.action.time / clipDur) * TAU;
        // the jockey rides the stride, and pushes and rocks once the whips are up
        r.jockey.position.y = Math.sin(ph * 2) * (0.03 + 0.025 * drive) * pace;
        r.jockey.rotation.x = Math.sin(ph) * (0.04 + 0.09 * drive) * pace;
        r.jockey.position.z = Math.sin(ph * 2 + 1) * 0.05 * drive * pace;
        for (const a of r.arms) a.rotation.x = 1.95 + Math.sin(ph * 2) * 0.32 * drive * pace;
        r.whip.rotation.x = drive > 0 ? 2.6 - drive * 1.2 + Math.sin(ph * 2 + 0.6) * 1.1 * drive * pace : 2.6;
        // turf and dust fly off the hind hooves
        if (!reduce && pace > 0.3 && !frozen && Math.random() < dt * slow * 26) {
          const k = dustNext++ % DUST;
          dustPos[k * 3] = r.root.position.x - 0.9; dustPos[k * 3 + 1] = 0.25; dustPos[k * 3 + 2] = laneZ(i) + (Math.random() - 0.5) * 0.5;
          dustLife[k] = 1;
        }
        if (!reduce && pace > 0.3 && !frozen && Math.random() < dt * slow * 40) {
          const k = clodNext++ % CLODS;
          clodPos[k * 3] = r.root.position.x - 1.0; clodPos[k * 3 + 1] = 0.08; clodPos[k * 3 + 2] = laneZ(i) + (Math.random() - 0.5) * 0.4;
          clodVel[k * 3] = speed * (0.35 + Math.random() * 0.3); clodVel[k * 3 + 1] = 1.5 + Math.random() * 2.5; clodVel[k * 3 + 2] = (Math.random() - 0.5) * 1.2;
          clodLife[k] = 0.9;
        }
      });
      if (!frozen) {
        const sdt = dt * (replaying ? SLOMO : 1);
        for (let k = 0; k < DUST; k++) {
          if (dustLife[k] <= 0) continue;
          dustLife[k] -= sdt * 0.9;
          dustPos[k * 3 + 1] += sdt * 0.5;
          dustPos[k * 3] += sdt * speed * 0.15;
          const c = Math.max(0, dustLife[k]) * 0.07;
          dustCol[k * 3] = c * 1.0; dustCol[k * 3 + 1] = c * 0.85; dustCol[k * 3 + 2] = c * 0.62;
          if (dustLife[k] <= 0) dustPos[k * 3 + 1] = -100;
        }
        dustGeo.attributes.position.needsUpdate = true;
        dustGeo.attributes.color.needsUpdate = true;
        for (let k = 0; k < CLODS; k++) {
          if (clodLife[k] <= 0) continue;
          clodLife[k] -= sdt;
          clodVel[k * 3 + 1] -= 9.8 * sdt;
          clodPos[k * 3] += clodVel[k * 3] * sdt; clodPos[k * 3 + 1] += clodVel[k * 3 + 1] * sdt; clodPos[k * 3 + 2] += clodVel[k * 3 + 2] * sdt;
          if (clodLife[k] <= 0 || clodPos[k * 3 + 1] < 0) { clodLife[k] = 0; clodPos[k * 3 + 1] = -100; }
        }
        clodGeo.attributes.position.needsUpdate = true;
      }

      // stall doors spring at the gun
      const open = inGates ? 0 : Math.min(1, Math.max(0, sinceGun / 0.35));
      const swing = (1 - Math.pow(1 - open, 3)) * Math.PI * 0.58;
      for (const d of doors) d.mesh.rotation.y = d.dir * swing;

      // light follows the field
      const sx = runners.length ? runners[star].root.position.x : fx;
      key.position.set(fx + 14, 30, outerZ + 26);
      key.target.position.set(fx - 2, 0, midZ);
      fill.position.set(fx - 10, 12, -30);
      fill.target.position.set(fx, 0, midZ);

      // camera
      const aspect = W / H;
      const wide = Math.min(1.9, Math.max(1, 1.7 / aspect));
      const after_u = now - race.endTs - PHOTO_HOLD;
      if (phase === "cancelled") set("wide", "Course", fx - 12, 9, -20, fx + 2, 0.5, midZ, 40);
      else if (inGates) {
        const t = reduce ? 0 : now - race.betCloseTs;
        const a = -0.55 - Math.min(0.7, t * 0.04);
        const R = 12 - Math.min(3, t * 0.12);
        set("stalls", "The stalls", Math.cos(a) * R + 0.5, 3.4, midZ + Math.sin(a) * R, 0.3, 1.1, midZ, 38);
      } else if (running && sinceGun < 3 && !reduce) set("head", "Head-on", 50, 1.7, midZ - 0.4, fx - 2, 1.1, midZ, 22);
      else if (running && left > 7) {
        const seg = reduce ? 0 : Math.floor((sinceGun - 3) / 8) % 4;
        const d = Math.sin(now * 0.35);
        if (seg === 0) set("track", "Tracking", fx - 3 + d, 3.1, -10, fx - 3.5, 1.0, midZ, 38);
        else if (seg === 1) set("rail", "Rail cam", fx + 6.5, 1.2, 0.3, fx - 5, 1.0, midZ + 1.2, 46);
        else if (seg === 2) set("heli", "Helicopter", fx - 15 + d * 3, 10, -15, fx - 2, 0.4, midZ + 1, 38);
        else set("front", "Front", fx + 10, 2.4, -5.8, fx - 3, 1.1, midZ, 38);
      } else if (running) set("closing", "Final 100m", fx + 7, 2.2, -6.2, fx - 1.5, 1.2, midZ, 40);
      else if (photo) set("photo", frozen ? "Photo finish camera" : "Slow motion replay", XF, 2.3, -17, XF, 1.0, midZ, 24);
      else if (after) {
        const a = reduce ? -1.2 : -1.6 + after_u * 0.22;
        const wz = runners.length ? laneZ(star) : midZ;
        set("winner", "Winner", sx + Math.cos(a) * 6.5, 2.4, wz + Math.sin(a) * 6.5, sx, 1.2, wz, 34);
      }
      // ease inside a shot, hard cut between shots, a little handheld sway on the tracking cameras
      if (shot === "photo" && shotEl.current) shotEl.current.textContent = frozen ? "Photo finish camera" : "Slow motion replay";
      const k = cut ? 1 : 1 - Math.exp(-dt * 7);
      camera.position.lerp(camGoal, k);
      look.lerp(lookGoal, k);
      const cutNow = cut;
      cut = false;
      swayT += dt;
      const sway = reduce || shot === "photo" || shot === "stalls" ? 0 : 0.06;
      camera.position.y += Math.sin(swayT * 1.3) * sway;
      camera.position.x += Math.sin(swayT * 0.9 + 1) * sway;
      camera.fov = Math.min(75, fovGoal * wide);
      camera.updateProjectionMatrix();
      camera.lookAt(look);

      // the winner is lit up
      const lit = after && runners.length ? Math.min(1, after_u / 0.8) : 0;
      winRing.material.opacity = lit * 0.85;
      if (runners.length) {
        winRing.position.x = sx; winRing.position.z = laneZ(star);
        spot.position.set(sx, 12, laneZ(star) - 2);
        spot.target.position.set(sx, 0, laneZ(star));
      }
      spot.intensity = lit * 380;

      const excite = reduce ? 0 : running ? Math.min(1, Math.max(0.1, (22 - left) / 16)) : photo || (after && after_u < 6) ? 1 : 0.1;
      crowd.offset.y = Math.abs(Math.sin(swayT * 11)) * 0.012 * excite;
      tierMat.emissiveIntensity = 0.2 + 0.18 * excite;
      // camera flashes in the stand, thicker near the line
      const rate = reduce ? 0 : photo || (after && after_u < 6) ? 30 : running && left < 10 ? 12 : running ? 3 : 1;
      if (Math.random() < rate * dt) {
        const fl = flashes.find((q) => q.life <= 0);
        const lx = Math.min(standTo, Math.max(standFrom, look.x + (Math.random() - 0.5) * 140));
        if (fl) {
          const t = Math.random();
          fl.s.position.set(lx, 1.6 + t * 13.4, sz + 0.3 + t * 18.4 - 0.4);
          fl.s.visible = true;
          fl.life = 1;
        }
      }
      for (const fl of flashes) {
        if (fl.life <= 0) continue;
        fl.life -= dt * 6;
        if (fl.life <= 0) { fl.s.visible = false; continue; }
        fl.s.scale.setScalar(1.6 * fl.life + 0.3);
        (fl.s.material as THREE.SpriteMaterial).opacity = fl.life;
      }

      renderer.render(scene, camera);

      // broadcast graphics
      canvas.style.filter = frozen ? "grayscale(1) contrast(1.25) brightness(1.06)" : "";
      if (photoEl.current) photoEl.current.style.opacity = frozen ? "1" : "0";
      box.classList.toggle("slomo", replaying);
      const pos = runners.map((r) => r.root.position.x);
      if (trackEl.current && runners.length) {
        const p = Math.min(1, Math.max(0, Math.max(...pos) / XF));
        trackEl.current.style.setProperty("--p", String(p));
        trackEl.current.style.opacity = running ? "1" : "0";
      }
      if (lowerEl.current && runners.length) {
        if (cutNow && running && sinceGun > 3) lowerUntil = now + 3.2;
        const show = running && now < lowerUntil;
        if (show) {
          const a = order[0], b = order[1];
          const gapM = b === undefined ? 0 : pos[a] - pos[b];
          lowerEl.current.style.setProperty("--c", LINEUP[a].color);
          lowerEl.current.querySelector("b")!.textContent = `${LINEUP[a].symbol} leads`;
          lowerEl.current.querySelector("span")!.textContent = b === undefined ? "" : `by ${lengths(Math.max(0, gapM))} from ${LINEUP[b].symbol}`;
        }
        lowerEl.current.classList.toggle("on", show);
      }
      if (gunEl.current) gunEl.current.style.opacity = !reduce && running && sinceGun < 0.4 ? String(0.7 * (1 - sinceGun / 0.4)) : "0";
      const leadX = runners.length ? Math.max(...runners.map((r) => r.root.position.x)) : fx;
      if (distEl.current) distEl.current.textContent = inGates ? "Loading" : running ? `${Math.max(0, Math.round(XF - leadX))}m to go` : photo ? "Photo" : "Result";
      if (clockEl.current) clockEl.current.textContent = running ? `0:${String(Math.max(0, Math.ceil(left))).padStart(2, "0")}` : inGates ? "0:00" : "Line";
      runners.forEach((r, i) => {
        const el = tags.current[i];
        if (!el) return;
        v3.set(r.root.position.x + 0.3, 2.35, laneZ(i)).project(camera);
        const hide = photo || v3.z > 1 || v3.x < -1.15 || v3.x > 1.15 || v3.y > 1.1 || v3.y < -1.1 || shot === "head";
        el.style.opacity = hide ? "0" : "1";
        el.style.transform = `translate(${((v3.x + 1) / 2) * W}px, ${((1 - v3.y) / 2) * H}px) translate(-50%, -100%)`;
        el.style.zIndex = String(Math.round((1 - v3.z) * 1e4));
      });
    };
    raf = requestAnimationFrame(draw);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
        const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
        for (const mat of mats) {
          for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
          mat.dispose();
        }
      });
      renderer.dispose();
    };
  }, [narrow]);

  const { race, ppm } = frame;
  const vals = LINEUP.map((_, i) => ppm[i] ?? 0);
  const order = vals.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).map((p) => p[1]);
  const rank: number[] = [];
  order.forEach((i, r) => { rank[i] = r; });

  return (
    <div className="r3" ref={wrap} style={{ height: narrow ? 420 : 560 }}>
      <canvas ref={cv} aria-label="Live race broadcast" role="img" />
      <div className="r3-tags" aria-hidden>
        {LINEUP.map((h, i) => (
          <div key={h.symbol} className={`r3-tag${rank[i] === 0 ? " lead" : ""}`} ref={(el) => { tags.current[i] = el; }} style={{ ["--c" as string]: h.color }}>
            <i>{i + 1}</i>{!narrow && <b>{h.symbol}</b>}<span className="num">{pct(vals[i])}</span>
          </div>
        ))}
      </div>
      <div className="r3-gun" ref={gunEl} />
      <div className="r3-bug">
        <span className="live">Live</span>
        <b>{TRACK.name}</b>
        <span className="num">Race {race.id}</span>
      </div>
      <div className="r3-clock">
        <b className="num" ref={clockEl}>0:00</b>
        <span className="num" ref={distEl} />
      </div>
      <ol className="r3-board" style={{ height: LINEUP.length * (narrow ? 24 : 30) }}>
        {LINEUP.map((h, i) => (
          <li key={h.symbol} style={{ transform: `translateY(${rank[i] * (narrow ? 24 : 30)}px)`, ["--c" as string]: h.color }} className={rank[i] === 0 ? "lead" : ""}>
            <em className="num">{rank[i] + 1}</em>
            <i>{i + 1}</i>
            {LOGO[h.symbol] && !narrow ? <img src={LOGO[h.symbol]} alt="" /> : null}
            {!narrow && <b>{h.symbol}</b>}
            <span className="num">{pct(vals[i])}</span>
          </li>
        ))}
      </ol>
      <div className="r3-lower" ref={lowerEl}><i /><b /><span className="num" /></div>
      <div className="r3-track" ref={trackEl} aria-hidden>
        <div className="r3-track-bar"><s /></div>
        {[4, 3, 2, 1].map((k) => <em key={k} style={{ left: `${(1 - (k * FURLONG) / dist(race.raceSecs || 60)) * 100}%` }}>{k}F</em>)}
        <em className="post" style={{ left: "100%" }}>Post</em>
      </div>
      <div className="r3-slomo">Slow motion</div>
      <div className="r3-shot" ref={shotEl} />
      <div className="r3-photo" ref={photoEl}>
        <span>Photo finish</span>
        <span className="num">Race {race.id}</span>
        <span className="num">{race.raceSecs.toFixed(2)}s</span>
      </div>
    </div>
  );
}
