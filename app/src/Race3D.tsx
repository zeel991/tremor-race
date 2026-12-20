// The race as a live TV broadcast of a floodlit night meeting, in 3D.
// The field runs a real straight: at the gun it leaves the stalls at 16 m/s, so a 60 s race is
// about 4.7 furlongs and the leader in % move hits the winning post exactly when the race ends.
// The gaps behind the leader are the real gaps in % move, rescaled to the field's spread.
// A director cuts between broadcast cameras (stalls, head-on, tracking, rail, helicopter),
// switches to the photo-finish camera on the line, freezes the print in black and white while
// Solana settles, then circles the winner as the field pulls up.
// Horse model: "Horse" by MAXDESIGN-3D (https://sketchfab.com/3d-models/horse-6d0f9c1ce82f41048a282b6c47a50684),
// licensed CC BY 4.0 (http://creativecommons.org/licenses/by/4.0/). We loop the gallop at the start of its take.
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Lensflare, LensflareElement } from "three/addons/objects/Lensflare.js";
import { clone as cloneSkinned } from "three/addons/utils/SkeletonUtils.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { LINEUP, TRACK } from "../../client/derby";
import { LOGO, LOGO_IMG } from "./ui";
import { PHOTO_HOLD, type RaceFrame } from "./raceShared";
import { buildCrowd } from "./crowdReact";

const V = 16;              // field speed, m/s
const RAMP = 2;            // seconds to reach full speed out of the stalls
const LANE = 1.75;         // lane width, m
const GAP = 12;            // metres from first to last at full spread
const FURLONG = 201.17;
const GAIT = 1.45;         // gallop clip speed at full pace (one stride is 0.67 s at 1x)
const PULL_UP = 3.5;       // seconds to pull up after the line
const SCALE = 0.0105;      // model units to metres: a thoroughbred, about 1.6 m at the withers
// multiplied over the chestnut coat texture: chestnut, bay, liver, brown-black, light chestnut, dark bay
const COATS: [number, number, number][] = [[1, 1, 1], [0.62, 0.5, 0.45], [0.8, 0.62, 0.55], [0.3, 0.26, 0.25], [1.35, 1.2, 1.05], [0.48, 0.36, 0.32]];
const TAU = Math.PI * 2;
const BACK = 0.2;          // saddle height above the spine bone
const REPLAY = 1.0;        // seconds of the run-in replayed in slow motion at the line
const SLOMO = 0.45;
const lengths = (m: number) => { const l = m / 2.4; return l < 0.15 ? "a nose" : l < 0.35 ? "a head" : l < 0.6 ? "a neck" : `${(Math.round(l * 4) / 4).toString().replace(".25", "¼").replace(".5", "½").replace(".75", "¾")} length${l >= 1.125 ? "s" : ""}`; };

const dist = (t: number) => (t <= 0 ? 0 : t < RAMP ? (V * t * t) / (2 * RAMP) : V * (t - RAMP / 2));
const laneZ = (i: number) => 1.3 + i * LANE;
const pct = (ppm: number) => `${ppm >= 0 ? "+" : ""}${(ppm / 1e4).toFixed(3)}%`;

const CANVASES = new Map<string, HTMLCanvasElement>();
let HORSE: Promise<import("three/addons/loaders/GLTFLoader.js").GLTF> | null = null;
function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, key?: string) {
  let c = key ? CANVASES.get(key) : undefined;
  if (!c) {
    c = document.createElement("canvas");
    c.width = w; c.height = h;
    draw(c.getContext("2d")!);
    if (key) CANVASES.set(key, c);
  }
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
    {
      const env = new THREE.Scene();
      env.background = new THREE.Color(0x020306);
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.02, 0.05, 0.025) }));
      ground.rotation.x = -Math.PI / 2; ground.position.y = -2;
      env.add(ground);
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        const lamp = new THREE.Mesh(new THREE.PlaneGeometry(8, 3), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 8.4, 7.4), side: THREE.DoubleSide }));
        lamp.position.set(Math.cos(a) * 40, 24, Math.sin(a) * 40);
        lamp.lookAt(0, 0, 0);
        env.add(lamp);
      }
      const pmrem = new THREE.PMREMGenerator(renderer);
      scene.environment = pmrem.fromScene(env, 0.03).texture;
      scene.environmentIntensity = 0.55;
      pmrem.dispose();
    }
    // bloom on the lamps and highlights
    const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: narrow ? 2 : 4 }));
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), narrow ? 0.45 : 0.6, 0.5, 0.82);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());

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

    // ── turf: blade-level detail every 3 m, cross-mown 12 m stripes worked out from world position ──
    const turf = tex(512, 512, (g) => {
      g.fillStyle = "#24502d"; g.fillRect(0, 0, 512, 512);
      const greens = ["#1d4426", "#2a5a33", "#305f36", "#22482a", "#3a6b3c", "#1a3d22", "#41713f"];
      for (let k = 0; k < 42000; k++) {
        const x = Math.random() * 512, y = Math.random() * 512, l = 2 + Math.random() * 5;
        g.strokeStyle = greens[Math.floor(Math.random() * greens.length)];
        g.globalAlpha = 0.35 + Math.random() * 0.5;
        g.lineWidth = 0.7 + Math.random() * 0.8;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 2.5, y - l); g.stroke();
      }
      g.globalAlpha = 1;
      for (let k = 0; k < 140; k++) {
        g.fillStyle = `rgba(20,14,8,${0.05 + Math.random() * 0.1})`;
        g.beginPath(); g.ellipse(Math.random() * 512, Math.random() * 512, 4 + Math.random() * 10, 2 + Math.random() * 5, Math.random() * 3, 0, TAU); g.fill();
      }
    }, "turf");
    turf.wrapS = turf.wrapT = THREE.RepeatWrapping;
    turf.repeat.set(4000 / 3, 1200 / 3);
    const turfMat = new THREE.MeshStandardMaterial({ map: turf, bumpMap: turf, bumpScale: 2.2, roughness: 0.92 });
    turfMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vWp;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvWp = (modelMatrix * vec4(transformed, 1.0)).xyz;");
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vWp;")
        .replace("#include <map_fragment>", `#include <map_fragment>
          float stripe = sign(sin(vWp.x * 0.2618));
          float cross = sign(sin(vWp.z * 0.33));
          float onTrack = step(-0.4, vWp.z) * step(vWp.z, ${(outerZ + 0.4).toFixed(2)});
          diffuseColor.rgb *= 1.0 + 0.1 * stripe + 0.035 * cross * (1.0 - onTrack) + 0.06 * onTrack;`);
    };
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(4000, 1200), turfMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(XF - 400, 0, 0);
    ground.receiveShadow = true;
    scene.add(ground);

    // ── running rails ──
    const railMat = new THREE.MeshPhysicalMaterial({ color: 0xf1f3ee, roughness: 0.45, clearcoat: 0.25, emissive: 0x111311 });
    const rx0 = -90, rx1 = XF + 400, step = 2.5, count = Math.ceil((rx1 - rx0) / step);
    const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.04, 1, 8), railMat, count * 2);
    const m4 = new THREE.Matrix4();
    for (let k = 0; k < count; k++) {
      posts.setMatrixAt(k, m4.makeTranslation(rx0 + k * step, 0.5, 0));
      posts.setMatrixAt(count + k, m4.makeTranslation(rx0 + k * step, 0.5, outerZ));
    }
    scene.add(posts);
    for (const z of [0, outerZ]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, rx1 - rx0, 12), railMat);
      rail.rotation.z = Math.PI / 2;
      rail.position.set((rx0 + rx1) / 2, 1.04, z);
      rail.castShadow = true;
      scene.add(rail);
    }

    // ── grandstand along the run-in ──
    const crowd = tex(1024, 512, (g) => {
      g.fillStyle = "#07090c"; g.fillRect(0, 0, 1024, 512);
      const shirts = ["#d9dcd6", "#2b3442", "#5b6b84", "#8a2f2f", "#c8f04b", "#e0b04a", "#3d5a40", "#a7a29a", "#1c1f24", "#6d4a7a", "#b6542e", "#f2efe6"];
      const skins = ["#e2b896", "#c08e6c", "#8d5c3e", "#f0cfb3", "#6b432c"];
      for (let row = 0; row < 40; row++) {
        const y = row * 12.8 + 4;
        // each terrace step catches a little light
        g.fillStyle = "rgba(255,255,255,0.035)"; g.fillRect(0, y + 8.5, 1024, 1.5);
        for (let x = (row % 2) * 3.5; x < 1024; x += 7) {
          if (Math.random() < 0.12) continue;
          const jx = x + Math.random() * 2, w = 4.2 + Math.random() * 1.2;
          g.globalAlpha = 0.55 + Math.random() * 0.4;
          g.fillStyle = shirts[Math.floor(Math.random() * shirts.length)];
          g.beginPath(); g.ellipse(jx + w / 2, y + 5.6, w / 2, 3.2, 0, Math.PI, 0); g.fill();
          g.fillRect(jx, y + 5.5, w, 3);
          g.fillStyle = skins[Math.floor(Math.random() * skins.length)];
          g.beginPath(); g.arc(jx + w / 2, y + 1.6, 1.7, 0, TAU); g.fill();
          if (Math.random() < 0.08) { g.fillStyle = "#f4f5f0"; g.fillRect(jx + w - 1, y - 3, 1, 4); }
        }
      }
      g.globalAlpha = 1;
    }, "crowd");
    crowd.wrapS = THREE.RepeatWrapping;
    const standLen = standTo - standFrom;
    const sz = outerZ + 9.4;
    const tierMat = new THREE.MeshStandardMaterial({ map: crowd, emissive: 0xffffff, emissiveMap: crowd, emissiveIntensity: 0.2, roughness: 1, side: THREE.DoubleSide });
    scene.add(quad([standFrom, 1.4, sz], [standTo, 1.4, sz], [standFrom, 15, sz + 18.6], [standTo, 15, sz + 18.6], tierMat, standLen / 24));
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
    // racegoers standing on the apron, two loose rows, thicker near the post
    const people = tex(2048, 128, (g) => {
      g.clearRect(0, 0, 2048, 128);
      const coats = ["#1c1f24", "#2b3442", "#3a3f46", "#5b6b84", "#6e5a48", "#8a2f2f", "#d9dcd6", "#2f4a36", "#a7a29a", "#141619", "#4a3b5c", "#c7b98f"];
      const skins = ["#e2b896", "#c08e6c", "#8d5c3e", "#f0cfb3", "#6b432c"];
      for (let x = 6; x < 2040; x += 12 + Math.random() * 16) {
        if (Math.random() < 0.22) x += 18;
        const h = 96 + Math.random() * 24, top = 128 - h, sw = 6 + Math.random() * 2.5, hip = 4.5 + Math.random() * 1.5;
        const coat = coats[Math.floor(Math.random() * coats.length)];
        const legTop = top + 16 + h * 0.42;
        // legs, then a tapered coat with rounded shoulders, a neck and a head
        g.fillStyle = Math.random() < 0.5 ? "#1a1c20" : "#2c2f36";
        g.fillRect(x - hip + 0.5, legTop, hip - 1, 128 - legTop);
        g.fillRect(x + 0.5, legTop, hip - 1, 128 - legTop);
        g.fillStyle = coat;
        g.beginPath();
        g.moveTo(x - sw + 2, top + 15);
        g.quadraticCurveTo(x - sw, top + 15, x - sw, top + 19);
        g.lineTo(x - hip - 0.5, legTop + 4);
        g.lineTo(x + hip + 0.5, legTop + 4);
        g.lineTo(x + sw, top + 19);
        g.quadraticCurveTo(x + sw, top + 15, x + sw - 2, top + 15);
        g.closePath(); g.fill();
        g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(x - 0.5, top + 16, 1, h * 0.4);
        const skin = skins[Math.floor(Math.random() * skins.length)];
        g.fillStyle = skin;
        g.fillRect(x - 1.6, top + 11, 3.2, 5);
        g.beginPath(); g.ellipse(x, top + 7, 4, 5.2, 0, 0, TAU); g.fill();
        g.fillStyle = ["#1a1310", "#3b2618", "#6b4a2b", "#b9a27a", "#111"][Math.floor(Math.random() * 5)];
        g.beginPath(); g.ellipse(x, top + 4.5, 4.2, 3, 0, Math.PI, 0); g.fill();
        if (Math.random() < 0.2) { g.fillStyle = "#15171a"; g.fillRect(x - 6, top + 2, 12, 2.5); g.fillRect(x - 3.8, top - 3, 7.6, 5.5); }
        if (Math.random() < 0.25) { g.fillStyle = coat; g.save(); g.translate(x + sw - 1, top + 18); g.rotate(-0.25 - Math.random() * 0.4); g.fillRect(-1.6, -22, 3.2, 22); g.fillStyle = skin; g.fillRect(-1.5, -26, 3, 4.5); g.restore(); }
      }
    }, "people");
    people.wrapS = THREE.RepeatWrapping;
    for (const [z, op] of [[outerZ + 2.4, 1], [outerZ + 5.2, 0.85]] as const) {
      for (const [x0, x1] of [[XF - 160, XF + 70], [standFrom + 20, XF - 160]] as const) {
        const len = x1 - x0, t = people.clone();
        t.repeat.set(len / (x0 < XF - 150 ? 140 : 70), 1); t.offset.x = Math.random(); t.needsUpdate = true;
        const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 1.8), new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.9, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.08, transparent: op < 1, opacity: op }));
        m.position.set((x0 + x1) / 2, 0.9, z);
        scene.add(m);
      }
    }
    add(new THREE.BoxGeometry(standLen, 1.4, 0.3), 0xd8dcd5, smid, 0.7, sz - 0.2);
    // the punters at the rail just past the post, who react to the result
    const punters = buildCrowd(scene, XF + 6, outerZ + 0.85);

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

    // a dark treeline behind the back straight, and a sky with town glow on the horizon
    const treeline = tex(2048, 256, (g) => {
      g.clearRect(0, 0, 2048, 256);
      g.fillStyle = "#08130b";
      g.beginPath(); g.moveTo(0, 256);
      let y = 150;
      for (let x = 0; x <= 2048; x += 6) {
        y = Math.max(40, Math.min(200, y + (Math.random() - 0.5) * 26));
        const crown = y - Math.abs(Math.sin(x * 0.021)) * 40 - Math.random() * 18;
        g.lineTo(x, crown);
      }
      g.lineTo(2048, 256); g.closePath(); g.fill();
    }, "treeline");
    treeline.wrapS = THREE.RepeatWrapping;
    for (const [z, hgt, op] of [[outerZ + 170, 22, 1], [outerZ + 280, 36, 0.9], [-170, 26, 1]] as const) {
      const t = treeline.clone();
      t.repeat.set((rx1 - rx0 + 1600) / 160, 1);
      t.offset.x = Math.random();
      t.needsUpdate = true;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(rx1 - rx0 + 1600, hgt), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: op, alphaTest: 0.4, side: THREE.DoubleSide, color: z < 0 ? 0x9aa69c : 0xffffff }));
      m.position.set((rx0 + rx1) / 2, hgt / 2 - 0.5, z);
      scene.add(m);
    }
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1900, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {},
      vertexShader: "varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec3 vP; void main(){
        float h = clamp(vP.y, 0.0, 1.0);
        vec3 top = vec3(0.012, 0.018, 0.035);
        vec3 hor = vec3(0.09, 0.075, 0.07);
        vec3 c = mix(hor, top, pow(h, 0.45));
        c += vec3(0.06, 0.035, 0.02) * exp(-h * 18.0);
        gl_FragColor = vec4(c, 1.0);
      }`,
    }));
    scene.add(sky);

    // floodlight towers
    const glow = tex(128, 128, (g) => {
      const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.25, "rgba(255,248,225,0.5)"); r.addColorStop(1, "rgba(255,248,225,0)");
      g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    }, "glow");
    const glowMat = new THREE.SpriteMaterial({ map: glow, color: 0xfff2d6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, transparent: true, opacity: 0.5 });
    for (let x = -60; x < rx1; x += 150) {
      for (const z of [-26, outerZ + 42]) {
        add(new THREE.CylinderGeometry(0.22, 0.35, 32, 8), 0x22272d, x, 16, z);
        add(new THREE.BoxGeometry(4.5, 2.2, 0.6), 0xfffbe8, x, 32.5, z, 0xfffbe8, 1.8);
        const sp = new THREE.Sprite(glowMat);
        sp.position.set(x, 32.5, z + (z < 0 ? 0.5 : -0.5));
        sp.scale.setScalar(9);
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
    const line = new THREE.Mesh(new THREE.PlaneGeometry(0.2, outerZ + 0.8), new THREE.MeshStandardMaterial({ color: 0xe8eae4, roughness: 0.9 }));
    line.rotation.x = -Math.PI / 2;
    line.position.set(XF, 0.02, outerZ / 2);
    scene.add(line);
    add(new THREE.CylinderGeometry(0.06, 0.06, 3.8, 10), 0xf4f5f0, XF, 1.9, outerZ + 0.55);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.5, 32), new THREE.MeshStandardMaterial({ color: 0xd8262c, emissive: 0x5a0a0c, side: THREE.DoubleSide }));
    disc.position.set(XF, 3.9, outerZ + 0.55);
    scene.add(disc);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.6, 32), new THREE.MeshStandardMaterial({ color: 0xe8eae4, roughness: 0.6, side: THREE.DoubleSide }));
    ring.position.copy(disc.position);
    scene.add(ring);
    add(new THREE.CylinderGeometry(0.08, 0.08, 2.6, 8), 0xf4f5f0, XF + 3, 1.3, -1.4);
    // the judge's box: white hut with a dark glazed band facing the line and a pitched cap
    add(new THREE.BoxGeometry(1.1, 1.5, 1.1), 0xf4f5f0, XF + 3, 3.3, -1.4);
    add(new THREE.BoxGeometry(1.14, 0.5, 1.14), 0x15191e, XF + 3, 3.55, -1.4);
    add(new THREE.BoxGeometry(1.3, 0.1, 1.3), 0x2a6b3f, XF + 3, 4.1, -1.4);
    const cap = add(new THREE.ConeGeometry(0.95, 0.45, 4), 0x2a6b3f, XF + 3, 4.37, -1.4);
    cap.rotation.y = Math.PI / 4;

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
    const doorMat = new THREE.MeshStandardMaterial({ color: 0xc9cfc8, roughness: 0.35, metalness: 0.7 });
    const stalls = new THREE.Group();
    const gz0 = laneZ(0) - LANE / 2, gz1 = laneZ(n - 1) + LANE / 2;
    for (let k = 0; k <= n; k++) {
      const z = gz0 + k * LANE;
      const panel = new THREE.Mesh(new THREE.BoxGeometry(3.7, 2.0, 0.1), padMat);
      panel.position.set(0, 1.25, z); panel.castShadow = true;
      stalls.add(panel);
      for (const x of [-1.85, 1.85]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.2, 0.12), gateMat);
        p.position.set(x, 1.6, z);
        stalls.add(p);
      }
    }
    for (const x of [-1.85, 1.85]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, gz1 - gz0 + 0.3), gateMat);
      beam.position.set(x, 3.15, (gz0 + gz1) / 2);
      stalls.add(beam);
    }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.08, gz1 - gz0 + 0.4), gateMat);
    roof.position.set(0, 3.32, (gz0 + gz1) / 2);
    roof.castShadow = true;
    stalls.add(roof);
    const doors: { mesh: THREE.Object3D; dir: number }[] = [];
    for (let i = 0; i < n; i++) {
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.36), new THREE.MeshBasicMaterial({ map: label(String(i + 1), 64, 48, "#0d0f10", "#ffffff", "800 34px sans-serif"), side: THREE.DoubleSide }));
      plate.position.set(1.94, 3.15, laneZ(i));
      plate.rotation.y = Math.PI / 2;
      stalls.add(plate);
      for (const side of [-1, 1]) {
        const hinge = new THREE.Group();
        hinge.position.set(1.9, 0, laneZ(i) + (side * LANE) / 2);
        // a barred steel gate leaf: frame, cross rail and vertical bars, padded at the top
        const w = LANE / 2 - 0.08, zc = (-side * w) / 2;
        const bar = (sx: number, sy: number, sz: number, x: number, y: number, z: number, m: THREE.Material = doorMat) => {
          const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
          b.position.set(x, y, z); b.castShadow = true; hinge.add(b);
        };
        bar(0.06, 0.06, w, 0, 0.45, zc);
        bar(0.06, 0.05, w, 0, 1.3, zc);
        bar(0.12, 0.16, w, 0, 2.12, zc, padMat);
        bar(0.06, 1.75, 0.06, 0, 1.27, -side * (w - 0.03));
        bar(0.06, 1.75, 0.06, 0, 1.27, -side * 0.03);
        for (let k = 1; k < 5; k++) bar(0.025, 1.62, 0.025, 0, 1.27, -side * (w * k) / 5);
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
    const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ map: glow, size: 1.4, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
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
    type Runner = {
      root: THREE.Group; mixer: THREE.AnimationMixer; action: THREE.AnimationAction; stand: THREE.AnimationAction;
      anchor: THREE.Group; bones: Record<"sp1" | "sp3" | "mouth" | "eyeL" | "eyeR", THREE.Object3D>;
      jockey: THREE.Group; pose: (drive: number, ph: number, pace: number) => void; whip: THREE.Group; gloves: THREE.Mesh[];
      reins: THREE.LineSegments; blinkers: THREE.Mesh[]; off: number; vel: number;
    };
    const runners: Runner[] = [];
    let clipDur = 1;
    let disposed = false;
    const herd = new THREE.Group();
    const built: Runner[] = [];
    HORSE ??= new GLTFLoader().loadAsync("/models/horse-real.glb");
    HORSE.then((gltf) => {
      if (disposed) return;
      const take = gltf.animations[0];
      if (!take) { fail.current(); return; }
      // the take: three gallop strides, then walking, turning and standing
      const gallop = THREE.AnimationUtils.subclip(take, "gallop", 0, 60, 30);
      const standing = THREE.AnimationUtils.subclip(take, "stand", 465, 540, 30);
      clipDur = gallop.duration;
      LINEUP.forEach((h, i) => {
        const root = new THREE.Group();
        root.rotation.y = Math.PI / 2;
        root.position.set(0, 0, laneZ(i));
        const [r, g, b] = COATS[i % COATS.length];
        const mesh = cloneSkinned(gltf.scene);
        mesh.scale.setScalar(SCALE);
        mesh.traverse((o) => {
          const m = o as THREE.SkinnedMesh;
          if (!m.isMesh) return;
          m.castShadow = true;
          m.frustumCulled = false;
          const mat = (m.material as THREE.MeshStandardMaterial).clone();
          if (mat.name === "Horse_Body") {
            mat.color.setRGB(r, g, b);
            mat.roughness = 0.42; mat.metalness = 0.0;
            mat.envMapIntensity = 0.9;
          } else {
            mat.color.setRGB(Math.min(1, r * 0.7), Math.min(1, g * 0.7), Math.min(1, b * 0.7));
            mat.roughness = 0.6;
          }
          m.material = mat;
        });
        root.add(mesh);
        const mixer = new THREE.AnimationMixer(mesh);
        const action = mixer.clipAction(gallop);
        const stand = mixer.clipAction(standing);
        action.play(); stand.play();
        action.time = (i * 0.29) % gallop.duration;
        stand.time = (i * 0.41) % standing.duration;

        mesh.position.z = -0.55; // centre the body over the root
        const bone = (name: string) => { let f: THREE.Object3D | undefined; mesh.traverse((o) => { if (!f && (o as THREE.Bone).isBone && o.name.startsWith(name)) f = o; }); return f!; };
        const bones = { sp1: bone("Spine1_"), sp3: bone("Spine3_"), mouth: bone("Mouth_"), eyeL: bone("Left_Eye_"), eyeR: bone("Right_Eye_") };

        // materials: racing silks in the token's colour with white hoops, glossy helmet and boots
        const hoops = tex(64, 128, (g) => {
          g.fillStyle = h.color; g.fillRect(0, 0, 64, 128);
          g.fillStyle = "rgba(255,255,255,0.92)"; g.fillRect(0, 44, 64, 14); g.fillRect(0, 78, 64, 14);
        });
        const silk = new THREE.MeshPhysicalMaterial({ map: hoops, roughness: 0.62, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x9a9a9a) });
        const sleeve = new THREE.MeshPhysicalMaterial({ color: h.color, roughness: 0.62, sheen: 0.35, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x9a9a9a) });
        const white = new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.75 });
        const boot = new THREE.MeshPhysicalMaterial({ color: 0x0c0c0c, roughness: 0.28, clearcoat: 0.8 });
        const skin = new THREE.MeshStandardMaterial({ color: 0xc08e6c, roughness: 0.6 });
        const leather = new THREE.MeshStandardMaterial({ color: 0x24160d, roughness: 0.45 });
        const capTex = tex(256, 128, (g) => {
          g.fillStyle = h.color; g.fillRect(0, 0, 256, 128);
          drawLogo(g, h.symbol, 128, 70, 34); drawLogo(g, h.symbol, 0, 70, 34); drawLogo(g, h.symbol, 256, 70, 34);
        });
        const im = LOGO_IMG[h.symbol];
        if (im && !im.complete) im.addEventListener("load", () => {
          const g = (capTex.image as HTMLCanvasElement).getContext("2d")!;
          drawLogo(g, h.symbol, 128, 70, 34); drawLogo(g, h.symbol, 0, 70, 34); drawLogo(g, h.symbol, 256, 70, 34);
          capTex.needsUpdate = true;
        }, { once: true });
        const helmetMat = new THREE.MeshPhysicalMaterial({ map: capTex, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.15 });

        // the saddle sits on the spine and follows its pitch every frame
        const anchor = new THREE.Group();
        root.add(anchor);
        const saddle = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.34, 4, 12), leather);
        saddle.rotation.x = Math.PI / 2; saddle.scale.set(1.05, 1, 0.22); saddle.position.set(0, 0.0, -0.06);
        saddle.castShadow = true;
        anchor.add(saddle);
        const girth = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.022, 6, 24, Math.PI), leather);
        girth.position.set(0, -0.02, 0.12); girth.rotation.set(Math.PI, Math.PI / 2, 0); girth.scale.set(1, 1.25, 1);
        anchor.add(girth);
        const cloth = tex(160, 112, (g) => {
          g.fillStyle = "#f4f5f0"; g.fillRect(0, 0, 160, 112);
          g.fillStyle = h.color; g.fillRect(0, 0, 160, 16);
          g.fillStyle = "#121212"; g.font = "800 66px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
          g.fillText(String(i + 1), 80, 66);
        });
        for (const s of [-1, 1]) {
          const c = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 0.4), new THREE.MeshStandardMaterial({ map: cloth, roughness: 0.85, side: THREE.DoubleSide }));
          c.position.set(s * 0.33, -0.2, -0.1);
          c.rotation.set(0, (s * Math.PI) / 2, s * 0.08);
          anchor.add(c);
        }

        // the jockey: standing in short stirrups, crouched over the withers
        const jockey = new THREE.Group();
        anchor.add(jockey);
        const Y = new THREE.Vector3(0, 1, 0);
        type Limb = { m: THREE.Mesh; len: number };
        const limb = (r: number, len: number, mat: THREE.Material): Limb => {
          const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 4, 10), mat);
          m.castShadow = true;
          jockey.add(m);
          return { m, len };
        };
        const pd = new THREE.Vector3();
        const pool = Array.from({ length: 40 }, () => new THREE.Vector3());
        let pi = 0;
        const place = (l: Limb, a: THREE.Vector3, b: THREE.Vector3) => {
          const d = pd.subVectors(b, a);
          const n = d.length();
          l.m.position.copy(a).addScaledVector(d, 0.5);
          l.m.quaternion.setFromUnitVectors(Y, d.divideScalar(n || 1));
          l.m.scale.set(1, n / (l.len || 1), 1);
        };
        const V3 = (x: number, y: number, z: number) => pool[pi++ % pool.length].set(x, y, z);
        const torso = limb(0.135, 0.4, silk);
        torso.m.scale.x = 1.05;
        const neckL = limb(0.055, 0.06, skin);
        const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14), skin);
        head.castShadow = true;
        jockey.add(head);
        const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.122, 24, 16, 0, TAU, 0, Math.PI * 0.56), helmetMat);
        helmet.castShadow = true;
        jockey.add(helmet);
        const peak = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.012, 16, 1, false, -Math.PI / 2, Math.PI), sleeve);
        jockey.add(peak);
        const goggles = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.018, 6, 20, Math.PI * 0.8), boot);
        jockey.add(goggles);
        const thighs = [limb(0.075, 0.26, white), limb(0.075, 0.26, white)];
        const shins = [limb(0.055, 0.3, boot), limb(0.055, 0.3, boot)];
        const uppers = [limb(0.05, 0.2, sleeve), limb(0.05, 0.2, sleeve)];
        const fores = [limb(0.045, 0.2, sleeve), limb(0.045, 0.2, sleeve)];
        const gloves = [0, 1].map(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), white); jockey.add(m); return m; });
        const whip = new THREE.Group();
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.012, 0.66, 6), boot);
        stick.position.y = 0.33;
        whip.add(stick);
        jockey.add(whip);
        const pose = (drive: number, ph: number, pace: number) => {
          const push = Math.sin(ph * 2) * (0.04 + 0.1 * drive) * pace;
          const hipY = 0.24 + Math.sin(ph * 2 + 0.4) * 0.03 * pace;
          const hip = V3(0, hipY, -0.08 + push * 0.3);
          const neck = V3(0, 0.42 - 0.04 * drive, 0.44 + push * 0.4);
          place(torso, hip, neck);
          const hc = V3(0, 0.5 - 0.04 * drive, 0.6 + push * 0.4);
          place(neckL, neck, hc);
          head.position.copy(hc).add(V3(0, -0.02, 0.02));
          helmet.position.copy(hc).add(V3(0, 0.0, -0.01));
          helmet.rotation.x = -0.35;
          peak.position.copy(hc).add(V3(0, 0.02, 0.1)); peak.rotation.x = -0.25;
          goggles.position.copy(hc).add(V3(0, 0.0, 0.03)); goggles.rotation.set(-0.2, 0, Math.PI * 0.1);
          [-1, 1].forEach((sd, k) => {
            const hipP = V3(sd * 0.12, hipY - 0.02, -0.06 + push * 0.3);
            const knee = V3(sd * 0.24, 0.12, 0.3);
            const foot = V3(sd * 0.29, -0.2, 0.16);
            place(thighs[k], hipP, knee);
            place(shins[k], knee, foot);
            const sh = V3(sd * 0.15, 0.39 - 0.04 * drive, 0.4 + push * 0.4);
            const hand = V3(sd * 0.09, 0.2 + Math.max(0, push) * 0.4, 0.84 + push * 1.6);
            const elbow = V3(sd * 0.21, 0.27, 0.58 + push * 0.8);
            place(uppers[k], sh, elbow);
            place(fores[k], elbow, hand);
            gloves[k].position.copy(hand);
            if (sd > 0) whip.position.copy(hand);
          });
        };
        pose(0, 0, 0);
        whip.rotation.x = 2.6;

        // reins from the hands to the bit, and blinkers at the eyes, in the silks colour
        const reinGeo = new THREE.BufferGeometry();
        reinGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(8 * 3), 3));
        const reins = new THREE.LineSegments(reinGeo, new THREE.LineBasicMaterial({ color: 0x2b1a0e }));
        reins.frustumCulled = false;
        herd.add(reins);
        const blinkers = [0, 1].map(() => {
          const c = new THREE.Mesh(new THREE.SphereGeometry(0.042, 12, 8, 0, TAU, 0, Math.PI / 2), leather);
          herd.add(c);
          return c;
        });
        herd.add(root);
        built.push({ root, mixer, action, stand, anchor, bones, jockey, pose, whip, gloves, reins, blinkers, off: 0, vel: 0 });
      });
      // compile every horse shader before the herd appears, so no frame stalls on first sight
      renderer.compileAsync(herd, camera, scene).catch(() => undefined).then(() => {
        if (disposed) return;
        scene.add(herd);
        runners.push(...built);
      });
    }).catch(() => { HORSE = null; if (!disposed) fail.current(); });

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
      composer.setSize(W, H);
      composer.setPixelRatio(renderer.getPixelRatio());
      camera.aspect = W / H;
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(box);

    // ── the director ──
    let shot = "", cut = true, photoT0 = 0, lowerUntil = 0, swayT = 0, afterT0 = 0, resultFor = -1;
    const v3 = new THREE.Vector3(), look = new THREE.Vector3();
    const camGoal = new THREE.Vector3(), lookGoal = new THREE.Vector3();
    let fovGoal = 40;
    const set = (id: string, name: string, px: number, py: number, pz: number, lx: number, ly: number, lz: number, fov: number) => {
      camGoal.set(px, py, pz);
      lookGoal.set(lx, ly, lz);
      fovGoal = fov;
      if (id !== shot) { shot = id; cut = true; if (shotEl.current) shotEl.current.textContent = name; }
    };

    const ta = new THREE.Vector3(), tb = new THREE.Vector3(), h0 = new THREE.Vector3(), h1 = new THREE.Vector3(), mo = new THREE.Vector3();
    const b0 = new THREE.Vector3(), b1 = new THREE.Vector3(), m0 = new THREE.Vector3(), m1 = new THREE.Vector3();
    // compile the whole scene's shaders before the first frame, then fade the view in
    let ready = false;
    renderer.compileAsync(scene, camera).catch(() => undefined).then(() => { ready = true; });
    let raf = 0, last = performance.now(), clockOff: number | null = null, gun = 0, gunRace = -1;
    // if a device can't keep up, step quality down: first bloom and resolution, then shadows
    let ema = 16.7, slowFor = 0, quality = 2, frames = 0;
    const degrade = () => {
      quality--;
      if (quality === 1) { bloom.enabled = false; renderer.setPixelRatio(Math.min(1.25, window.devicePixelRatio || 1)); }
      else renderer.setPixelRatio(1);
      resize();
    };
    const draw = (ts: number) => {
      raf = requestAnimationFrame(draw);
      if (!ready) { last = ts; return; }
      if (canvas.style.opacity !== "1") requestAnimationFrame(() => { canvas.style.opacity = "1"; });
      const gap = ts - last;
      const calm = shot === "track" || shot === "heli" || shot === "winner" || shot === "crowd";
      if (gap > 0 && gap < 200 && ++frames > 120) {
        ema += (gap - ema) * 0.05;
        slowFor = ema > 26 ? slowFor + 1 : 0;
        if (slowFor > 90 && quality > 0 && calm) { degrade(); slowFor = 0; ema = 16.7; }
      }
      const dt = Math.min(0.05, gap / 1000); last = ts;
      const { race, ppm, phase } = f.current;
      const wallOff = Date.now() / 1000 - ts / 1000;
      clockOff = clockOff === null || Math.abs(wallOff - clockOff) > 0.25 ? wallOff : clockOff + (wallOff - clockOff) * 0.002;
      const now = clockOff + ts / 1000;
      if (race.id !== gunRace) { gunRace = race.id; gun = 0; }
      if (phase === "running" && !gun) gun = Math.max(race.startTs, now);
      const gunAt = gun || race.startTs;
      const hold = phase === "finished" && race.endTs > 0 && now - race.endTs < PHOTO_HOLD;
      const inGates = phase === "gates" || phase === "betting" || (phase === "running" && now < gunAt);
      const left = race.endTs - now;
      // race time runs from the gun we saw to the real end, so a late start never teleports the field
      const sinceGun = race.endTs > gunAt ? ((now - gunAt) / (race.endTs - gunAt)) * (race.endTs - race.startTs) : now - gunAt;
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
        if (!photo) { const k = 1.8; r.vel += (k * k * (target - r.off) - 2 * k * r.vel) * dt; r.off += r.vel * dt; }
        const slow = replaying ? SLOMO : 1;
        r.root.position.x = fx + r.off;
        const pace = replaying ? 1 : speed / V;
        const gw = inGates || phase === "cancelled" ? 0 : Math.min(1, Math.max(pace * 2.5, after ? 0.25 : 1));
        r.action.setEffectiveWeight(gw); r.stand.setEffectiveWeight(1 - gw);
        r.action.timeScale = GAIT * (1 + 0.15 * drive) * Math.max(pace, 0.35);
        r.stand.timeScale = 1;
        if (!frozen && !reduce) r.mixer.update(dt * slow);
        const ph = (r.action.time / (clipDur / 3)) * Math.PI; // the clip holds three strides
        // the jockey rides the stride, and pushes and rocks once the whips are up
        // saddle and rider ride the real spine; reins run to the bit, blinkers sit on the eyes
        r.root.updateMatrixWorld(true);
        r.bones.sp1.getWorldPosition(ta); r.bones.sp3.getWorldPosition(tb);
        r.root.worldToLocal(ta); r.root.worldToLocal(tb);
        r.anchor.position.set(ta.x, ta.y + BACK, ta.z + 0.02);
        r.anchor.rotation.x = -Math.atan2(tb.y - ta.y, tb.z - ta.z);
        r.pose(drive, ph, pace);
        r.anchor.updateMatrixWorld(true);
        r.gloves[0].getWorldPosition(h0); r.gloves[1].getWorldPosition(h1);
        r.bones.mouth.getWorldPosition(mo);
        b0.set(mo.x, mo.y + 0.02, mo.z + 0.07); b1.set(mo.x, mo.y + 0.02, mo.z - 0.07);
        m0.lerpVectors(h0, b0, 0.5).y -= 0.05; m1.lerpVectors(h1, b1, 0.5).y -= 0.05;
        const ra = r.reins.geometry.attributes.position as THREE.BufferAttribute;
        [h0, m0, m0, b0, h1, m1, m1, b1].forEach((v, k) => ra.setXYZ(k, v.x, v.y, v.z));
        ra.needsUpdate = true;
        r.bones.eyeL.getWorldPosition(ta); r.blinkers[0].position.set(ta.x, ta.y, ta.z - 0.025); r.blinkers[0].rotation.set(-Math.PI / 2, 0, 0); r.blinkers[0].scale.set(1, 0.55, 1);
        r.bones.eyeR.getWorldPosition(ta); r.blinkers[1].position.set(ta.x, ta.y, ta.z + 0.025); r.blinkers[1].rotation.set(Math.PI / 2, 0, 0); r.blinkers[1].scale.set(1, 0.55, 1);
        r.whip.rotation.x = drive > 0 ? 2.6 - drive * 1.2 + Math.sin(ph * 2 + 0.6) * 1.1 * drive * pace : 2.6;
        // turf and dust fly off the hind hooves
        if (!reduce && pace > 0.3 && !frozen && Math.random() < dt * slow * 26) {
          const k = dustNext++ % DUST;
          dustPos[k * 3] = r.root.position.x - 1.3; dustPos[k * 3 + 1] = 0.25; dustPos[k * 3 + 2] = laneZ(i) + (Math.random() - 0.5) * 0.5;
          dustLife[k] = 1;
        }
        if (!reduce && pace > 0.3 && !frozen && Math.random() < dt * slow * 40) {
          const k = clodNext++ % CLODS;
          clodPos[k * 3] = r.root.position.x - 1.4; clodPos[k * 3 + 1] = 0.08; clodPos[k * 3 + 2] = laneZ(i) + (Math.random() - 0.5) * 0.4;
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
          const c = Math.max(0, dustLife[k]) * 0.03;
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
      // time since this client first showed the result (the settle can land after the photo hold)
      if (after && !afterT0) afterT0 = now;
      if (!after) afterT0 = 0;
      const at = after ? now - afterT0 : 0;
      if (after && resultFor !== race.id && runners.length) {
        resultFor = race.id;
        const second = order.find((i) => i !== star) ?? star;
        punters.setResult(LINEUP[star].color, LINEUP[second].color, order.filter((i) => i !== star && i !== second).map((i) => LINEUP[i].color));
      }
      const near = (running && left < 16) || photo;
      punters.group.visible = after || near;
      if (punters.group.visible) punters.update(after ? "result" : near ? "cheer" : "idle", reduce ? 2.5 : now, reduce ? 4 : at - 3.4, dt);
      if (phase === "cancelled") set("wide", "Course", fx - 12, 9, -20, fx + 2, 0.5, midZ, 40);
      else if (inGates) {
        const t = reduce ? 0 : now - race.betCloseTs;
        const a = -0.55 - Math.min(0.7, t * 0.04);
        const R = 12 - Math.min(3, t * 0.12);
        set("stalls", "The stalls", Math.cos(a) * R + 0.5, 3.8, midZ + Math.sin(a) * R, 0.3, 1.4, midZ, 40);
      } else if (running && sinceGun < 3 && !reduce) set("head", "Head-on", 50, 1.7, midZ - 0.4, fx - 2, 1.1, midZ, 22);
      else if (running && left > 7) {
        const seg = reduce ? 0 : Math.floor((sinceGun - 3) / 8) % 4;
        const d = Math.sin(now * 0.35);
        if (seg === 0) set("track", "Tracking", fx - 3 + d, 3.4, -10.5, fx - 4, 1.3, midZ, 38);
        else if (seg === 1) set("rail", "Rail cam", fx + 7.5, 1.5, 0.3, fx - 5, 1.3, midZ + 1.2, 46);
        else if (seg === 2) set("heli", "Helicopter", fx - 15 + d * 3, 10, -15, fx - 2, 0.4, midZ + 1, 38);
        else set("front", "Front", fx + 10, 2.4, -5.8, fx - 3, 1.1, midZ, 38);
      } else if (running) set("closing", "Final 100m", fx + 6 - Math.sin(now * 0.35) * 0.4, 2.5, -4.8, fx - 2.5, 1.2, midZ + 0.6, 38);
      else if (photo) set("photo", frozen ? "Photo finish camera" : "Slow motion replay", XF, 2.6, -18, XF, 1.3, midZ, 25);
      else if (after && at > 3.2 && at < 12.2) {
        // cut to the punters at the rail and pan along them as each one takes the result in
        const k = reduce ? 0.5 : Math.min(1, (at - 3.2) / 8.2), ease = k * k * (3 - 2 * k);
        const px = punters.x0 + 1.1 + (punters.x1 - punters.x0 - 2.2) * ease;
        set("crowd", "The crowd", px - 0.5, 1.95, outerZ - 3.3, px, 1.2, outerZ + 1.1, 38);
      }
      else if (after) {
        const a = reduce ? -1.2 : -Math.PI / 2 + Math.sin(after_u * 0.22) * 0.85; // sweep on the inside, clear of the field
        const wz = runners.length ? laneZ(star) : midZ;
        set("winner", "Winner", sx + Math.cos(a) * 8, 1.9, wz - 1 + Math.sin(a) * (wz + 7), sx, 3.3, wz, 36); // horse in the lower third, under the result card
      }
      // ease inside a shot, hard cut between shots, a little handheld sway on the tracking cameras
      if (shot === "photo" && shotEl.current) shotEl.current.textContent = frozen ? "Photo finish camera" : "Slow motion replay";
      const cutNow = cut;
      cut = false;
      swayT += dt;
      const sway = reduce || shot === "photo" || shot === "stalls" ? 0 : 0.05;
      camera.position.copy(camGoal);
      camera.position.y += Math.sin(swayT * 1.3) * sway;
      camera.position.x += Math.sin(swayT * 0.9 + 1) * sway;
      look.copy(lookGoal);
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
      spot.intensity = lit * 90;

      const excite = reduce ? 0 : running ? Math.min(1, Math.max(0.1, (22 - left) / 16)) : photo || (after && after_u < 6) ? 1 : 0.1;
      crowd.offset.y = (0.5 + 0.5 * Math.sin(swayT * 5)) * 0.004 * excite;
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

      composer.render(dt);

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
        v3.set(r.root.position.x + 0.4, 2.95, laneZ(i)).project(camera);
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

  const { race, ppm, phase } = frame;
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
        {phase === "finished" ? <span className="live result">Result</span> : phase === "cancelled" ? <span className="live result">Void</span> : <span className="live">Live</span>}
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
