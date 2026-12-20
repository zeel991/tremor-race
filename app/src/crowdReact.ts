// Racegoers at the rail past the winning post who react to the result: winners go wild, a
// second-place backer claps politely, losers fall apart (head in hands, knees, a torn shirt,
// a ripped ticket, a stomped hat, a shove). Simple rigged figures, posed procedurally each frame.
import * as THREE from "three";

type Role = "wild" | "wildHat" | "shover" | "victim" | "tear" | "clap" | "despair" | "kneel" | "ticket" | "stomp";
export type CrowdMode = "idle" | "cheer" | "result";

interface Limb { pivot: THREE.Group; joint: THREE.Group }
interface Person {
  role: Role; delay: number; baseX: number; baseZ: number; yaw: number; side0: number;
  root: THREE.Group; hips: THREE.Group; spine: THREE.Group; head: THREE.Group;
  legs: Limb[]; arms: Limb[]; flaps: THREE.Group[]; mouth: THREE.Mesh; hat: THREE.Group | null; ticket: THREE.Mesh;
  rosette: THREE.MeshStandardMaterial; confetti: { m: THREE.Mesh; v: THREE.Vector3; live: boolean }[]; thrown: boolean;
}

const SKIN = [0xe8c4a8, 0xc99a78, 0x8d5a3b, 0xf1d2bc, 0x6b4430, 0xd9ab88];
const SHIRT = [0xf3f1ea, 0x2f4f86, 0xa53a35, 0x6f8f5a, 0xe2c25c, 0x7d6aa8, 0x3d8e9b, 0xd98a4a, 0x2b2b2e, 0xc96f97];
const TROUSERS = [0x23262b, 0x3a3f4a, 0x5b4c3a, 0x1f2a3a, 0x6c6f73];
const HAIR = [0x1b1410, 0x3a2617, 0x7a5a32, 0xb8b1a6, 0x0f0f10];

const cap = (r: number, len: number) => {
  const g = new THREE.CapsuleGeometry(r, len, 4, 10);
  g.translate(0, -(len / 2 + r), 0); // top of the capsule at the joint
  return g;
};

export function buildCrowd(scene: THREE.Scene, x0: number, zFront: number) {
  const group = new THREE.Group();
  scene.add(group);
  const mat = (c: number, rough = 0.75) => new THREE.MeshStandardMaterial({ color: c, roughness: rough });
  const skinMats = SKIN.map((c) => mat(c, 0.6));
  const trouserMats = TROUSERS.map((c) => mat(c, 0.85));
  const hairMats = HAIR.map((c) => mat(c, 0.9));
  const dark = new THREE.MeshStandardMaterial({ color: 0x141012, roughness: 0.4 });
  const mouthMat = new THREE.MeshStandardMaterial({ color: 0x3a1214, roughness: 0.6 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf6f4ec, roughness: 0.8, side: THREE.DoubleSide });
  const g = {
    thigh: cap(0.068, 0.32), shin: cap(0.056, 0.33), foot: new THREE.BoxGeometry(0.1, 0.07, 0.24),
    torso: new THREE.CapsuleGeometry(0.16, 0.3, 4, 12), chest: new THREE.BoxGeometry(0.24, 0.4, 0.02),
    flap: new THREE.BoxGeometry(0.155, 0.44, 0.02), neck: new THREE.CylinderGeometry(0.045, 0.05, 0.1, 8),
    head: new THREE.SphereGeometry(0.1, 16, 12), hair: new THREE.SphereGeometry(0.104, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.5),
    nose: new THREE.ConeGeometry(0.018, 0.04, 6),
    knee: new THREE.SphereGeometry(0.06, 10, 8), elbow: new THREE.SphereGeometry(0.047, 10, 8),
    eye: new THREE.SphereGeometry(0.013, 8, 6), mouth: new THREE.SphereGeometry(0.03, 12, 8),
    upper: cap(0.05, 0.22), fore: cap(0.043, 0.2), hand: new THREE.SphereGeometry(0.048, 10, 8),
    brim: new THREE.CylinderGeometry(0.165, 0.165, 0.012, 20), crown: new THREE.CylinderGeometry(0.095, 0.1, 0.11, 16),
    ticket: new THREE.PlaneGeometry(0.075, 0.12), rosette: new THREE.CircleGeometry(0.04, 14), bit: new THREE.PlaneGeometry(0.045, 0.035),
  };
  const mesh = (geo: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = false; o.receiveShadow = false;
    parent.add(o);
    return o;
  };
  const grp = (parent: THREE.Object3D, x = 0, y = 0, z = 0) => { const o = new THREE.Group(); o.position.set(x, y, z); parent.add(o); return o; };

  // front row along the rail, left to right as the camera sees them, then a back row
  const front: Role[] = ["wild", "shover", "victim", "tear", "clap", "despair", "kneel", "ticket", "wildHat", "stomp"];
  const back: Role[] = ["despair", "wild", "clap"];
  const people: Person[] = [];
  const make = (role: Role, x: number, z: number, k: number) => {
    const rnd = (a: number) => (Math.sin(k * 12.9898 + a * 78.233) * 43758.5453) % 1;
    const r = (a: number) => Math.abs(rnd(a));
    const skin = skinMats[Math.floor(r(1) * skinMats.length)];
    const shirtMat = mat(SHIRT[k % SHIRT.length], 0.8);
    const legMat = trouserMats[Math.floor(r(2) * trouserMats.length)];
    const s = 0.94 + r(3) * 0.12; // height
    const root = grp(group, x, 0, z);
    root.scale.setScalar(s);
    const hips = grp(root, 0, 0.95, 0);
    const legs: Limb[] = [-1, 1].map((sd) => {
      const pivot = grp(hips, sd * 0.095, 0, 0);
      mesh(g.thigh, legMat, pivot);
      const joint = grp(pivot, 0, -0.46, 0);
      mesh(g.knee, legMat, joint);
      mesh(g.shin, legMat, joint);
      mesh(g.foot, mat(0x18171a, 0.5), joint, 0, -0.47, -0.05);
      return { pivot, joint };
    });
    const spine = grp(hips, 0, 0, 0);
    const torso = mesh(g.torso, shirtMat, spine, 0, 0.32, 0);
    torso.scale.set(1, 1, 0.68);
    mesh(g.chest, skin, spine, 0, 0.33, -0.118);
    const rosette = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, emissive: 0x000000 });
    const flaps = [-1, 1].map((sd) => {
      const p = grp(spine, sd * 0.155, 0.33, -0.131);
      const f = mesh(g.flap, shirtMat, p, -sd * 0.078, 0, 0);
      if (sd < 0) { const ro = mesh(g.rosette, rosette, f, 0.0, 0.1, -0.012); ro.rotation.y = Math.PI; }
      return p;
    });
    mesh(g.neck, skin, spine, 0, 0.64, 0);
    const head = grp(spine, 0, 0.68, 0);
    const hd = mesh(g.head, skin, head, 0, 0.1, 0);
    hd.scale.set(0.9, 1.08, 0.96);
    const nose = mesh(g.nose, skin, head, 0, 0.09, -0.1);
    nose.rotation.x = -Math.PI / 2;
    for (const sd of [-1, 1]) mesh(g.eye, dark, head, sd * 0.034, 0.125, -0.088);
    const mouth = mesh(g.mouth, mouthMat, head, 0, 0.045, -0.088);
    mesh(g.hair, hairMats[Math.floor(r(4) * hairMats.length)], head, 0, 0.115, 0.008);
    let hat: THREE.Group | null = null;
    if (role === "wildHat" || role === "stomp" || r(5) < 0.3) {
      hat = grp(head, 0, 0.17, 0);
      const hm = mat(role === "stomp" ? 0x2a2522 : [0xd8cfb5, 0x2a2522, 0x5a4632][k % 3], 0.85);
      mesh(g.brim, hm, hat); mesh(g.crown, hm, hat, 0, 0.06, 0);
    }
    const arms: Limb[] = [-1, 1].map((sd) => {
      const pivot = grp(spine, sd * 0.215, 0.54, 0);
      mesh(g.upper, shirtMat, pivot);
      const joint = grp(pivot, 0, -0.31, 0);
      mesh(g.elbow, shirtMat, joint);
      mesh(g.fore, skin, joint);
      mesh(g.hand, skin, joint, 0, -0.3, 0);
      return { pivot, joint };
    });
    const ticket = mesh(g.ticket, white, arms[1].joint, 0.02, -0.34, -0.03);
    ticket.rotation.set(-0.3, 0.2, 0.4);
    const confetti = role === "ticket"
      ? Array.from({ length: 12 }, () => { const m = mesh(g.bit, white, group); m.visible = false; return { m, v: new THREE.Vector3(), live: false }; })
      : [];
    people.push({
      role, delay: 0.15 + r(6) * 0.35 + (x - x0) * 0.55, baseX: x, baseZ: z, yaw: (r(7) - 0.5) * 0.4, side0: r(8) * 6,
      root, hips, spine, head, legs, arms, flaps, mouth, hat, ticket, rosette, confetti, thrown: false,
    });
  };
  front.forEach((role, i) => make(role, x0 + i * 0.78 + (i % 2) * 0.06, zFront + (i % 3) * 0.12, i));
  back.forEach((role, i) => make(role, x0 + 1.2 + i * 2.4, zFront + 1.1, 20 + i));
  // the shove lands on the victim: one clock for the pair
  const victim = people.find((p) => p.role === "victim")!;
  victim.delay = people.find((p) => p.role === "shover")!.delay;

  const reset = (p: Person) => {
    p.root.position.set(p.baseX, 0, p.baseZ); p.root.rotation.set(0, p.yaw, 0);
    p.hips.position.y = 0.95; p.hips.rotation.set(0, 0, 0);
    p.spine.rotation.set(0, 0, 0); p.head.rotation.set(0, 0, 0);
    p.legs.forEach((l) => { l.pivot.rotation.set(0, 0, 0); l.joint.rotation.set(0, 0, 0); });
    p.arms.forEach((a, k) => { const sd = k ? 1 : -1; a.pivot.rotation.set(0.05, 0, sd * 0.12); a.joint.rotation.set(0.15, 0, 0); });
    p.flaps.forEach((f) => f.rotation.set(0, 0, 0));
    p.mouth.scale.set(1.1, 0.25, 0.45);
  };
  const shout = (p: Person, open: number) => p.mouth.scale.set(1.1 - open * 0.25, 0.25 + open * 1.1, 0.5);
  const arm = (p: Person, k: number, ux: number, uz: number, fx: number) => {
    const sd = k ? 1 : -1;
    p.arms[k].pivot.rotation.set(ux, 0, sd * uz);
    p.arms[k].joint.rotation.set(fx, 0, 0);
  };
  const both = (p: Person, ux: number, uz: number, fx: number) => { arm(p, 0, ux, uz, fx); arm(p, 1, ux, uz, fx); };
  const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const jump = (p: Person, u: number, h: number, rate: number) => {
    const air = Math.max(0, Math.sin(u * rate * Math.PI));
    p.root.position.y = air * h;
    p.legs.forEach((l) => { l.pivot.rotation.x = air * 0.7; l.joint.rotation.x = -air * 1.1; });
    return air;
  };
  const hatHome = (p: Person) => { if (p.hat && p.hat.parent !== p.head) { p.head.add(p.hat); } if (p.hat) { p.hat.position.set(0, 0.17, 0); p.hat.rotation.set(0, 0, 0); p.hat.scale.set(1, 1, 1); } };

  // one role per pose function; u = seconds since this person's reaction started
  const act: Record<Role, (p: Person, u: number, t: number) => void> = {
    wild: (p, u) => {
      const air = jump(p, u, 0.3, 1.9);
      both(p, 0.25, 2.45 + Math.sin(u * 12) * 0.25, 0.35);
      p.head.rotation.x = 0.35; p.root.rotation.y = p.yaw + Math.sin(u * 2.2) * 0.6;
      p.spine.rotation.x = 0.1 + air * 0.1;
      shout(p, 0.7 + 0.3 * Math.sin(u * 9));
    },
    wildHat: (p, u) => {
      act.wild(p, u, 0);
      arm(p, 1, 0.3, 2.9, 0.1); // the throwing arm stays up to catch
      if (!p.hat) return;
      const c = u % 2.4, tau = c - 0.3;
      if (tau > 0 && tau < 1.0) {
        p.hat.position.set(0.05, 0.17 + 5 * tau - 5 * tau * tau, 0);
        p.hat.rotation.set(tau * 9, 0, tau * 3);
      } else hatHome(p);
    },
    victim: (p, u, t) => {
      const c = u % 3.4;
      const hit = smooth(0.75, 0.95, c) * (1 - smooth(1.6, 2.3, c));
      if (hit < 0.02) { act.wild(p, u, t); return; }
      p.root.position.x = p.baseX + hit * 0.42;
      p.spine.rotation.z = -hit * 0.45; p.head.rotation.z = -hit * 0.3;
      arm(p, 0, 0.6, 1.4 + Math.sin(t * 22) * 0.5, 0.4); arm(p, 1, 0.3, 1.8 + Math.cos(t * 19) * 0.5, 0.3);
      p.legs[1].pivot.rotation.z = hit * 0.35; p.legs[0].pivot.rotation.z = hit * 0.15;
    },
    shover: (p, u, t) => {
      const c = u % 3.4;
      p.root.rotation.y = -1.15; // turned towards the celebrating winner to the right
      const push = smooth(0.55, 0.75, c) * (1 - smooth(0.95, 1.4, c));
      if (push > 0.02) {
        both(p, 1.45, -0.1, 0.05 * (1 - push));
        p.root.position.x = p.baseX + push * 0.18; p.spine.rotation.x = -0.35 * push;
        p.legs[0].pivot.rotation.x = -0.35 * push; p.legs[1].pivot.rotation.x = 0.4 * push;
      } else {
        // jabbing finger and shouting
        arm(p, 1, 1.2 + Math.sin(t * 9) * 0.25, 0.1, 0.5); arm(p, 0, 0.3, 0.6, 1.7);
        p.head.rotation.x = -0.15 + Math.sin(t * 8) * 0.08; p.spine.rotation.x = -0.15;
        shout(p, 0.5 + 0.5 * Math.abs(Math.sin(t * 7)));
      }
    },
    tear: (p, u, t) => {
      if (u < 0.7) { // grab the collar
        const k = smooth(0, 0.5, u);
        both(p, 1.0 * k, -0.45 * k, 2.1 * k); p.head.rotation.x = -0.25 * k; p.spine.rotation.x = -0.1 * k;
        return;
      }
      const o = smooth(0.7, 0.95, u);
      p.flaps.forEach((f, k) => { const sd = k ? 1 : -1; f.rotation.y = -sd * (1.75 * o + Math.sin(t * 7 + k) * 0.08 * o); });
      const roar = smooth(0.85, 1.2, u);
      // arms flung wide, fists shaking at the sky
      both(p, 0.3 + roar * 0.2, 1.15 + Math.sin(t * 10) * 0.12, 0.4 + roar * 1.4);
      p.head.rotation.x = 0.45 * roar; p.spine.rotation.x = 0.22 * roar;
      p.hips.position.y = 0.95 - 0.06 * roar; p.legs.forEach((l, k) => { l.pivot.rotation.z = (k ? 1 : -1) * 0.18 * roar; });
      p.root.position.x = p.baseX + Math.sin(t * 13) * 0.015 * roar;
      shout(p, roar * (0.85 + 0.15 * Math.sin(t * 11)));
    },
    clap: (p, u) => {
      both(p, 0.75, -0.18 - 0.13 * Math.sin(u * 14), 1.05);
      p.head.rotation.x = Math.sin(u * 3) * 0.06; shout(p, 0.15);
    },
    despair: (p, u) => {
      const k = smooth(0, 0.6, u);
      both(p, 2.15 * k, 0.55 * k, 2.3 * k); // hands on the head
      p.spine.rotation.x = -0.55 * k; p.head.rotation.x = -0.35 * k;
      p.spine.rotation.z = Math.sin(u * 1.6) * 0.14 * k;
      p.hips.position.y = 0.95 - 0.05 * k;
    },
    kneel: (p, u, t) => {
      const k = smooth(0, 0.5, u);
      p.hips.position.y = 0.95 - 0.44 * k;
      p.legs.forEach((l) => { l.pivot.rotation.x = 0.12 * k; l.joint.rotation.x = -1.5 * k; });
      if (u < 3.2) { // to the heavens
        both(p, 2.75 * k + Math.sin(t * 11) * 0.08, 0.38, 0.35);
        p.head.rotation.x = 0.55 * k; p.spine.rotation.x = 0.12 * k; shout(p, k);
      } else { // pounding the turf
        const b = Math.abs(Math.sin((u - 3.2) * 6));
        p.spine.rotation.x = -0.75; p.head.rotation.x = -0.2;
        both(p, 0.9 + b * 0.6, 0.15, 0.2 + b * 0.4);
      }
    },
    ticket: (p, u, t) => {
      if (u < 0.9) { arm(p, 1, 1.25, 0.05, 1.25); p.head.rotation.x = -0.25; p.ticket.visible = true; return; }
      if (u < 1.3) { both(p, 1.0, -0.2 + Math.sin(t * 30) * 0.08, 1.4); p.ticket.visible = true; return; }
      const thr = smooth(1.3, 1.5, u) * (1 - smooth(2.0, 2.4, u));
      if (!p.thrown && u > 1.4) {
        p.thrown = true; p.ticket.visible = false;
        const hand = new THREE.Vector3(); p.arms[1].joint.getWorldPosition(hand);
        p.confetti.forEach((c, i) => {
          c.live = true; c.m.visible = true;
          c.m.position.copy(hand).add(new THREE.Vector3(0, 0.4, 0));
          c.v.set(Math.sin(i * 2.4) * 0.9, 2.6 + (i % 4) * 0.35, Math.cos(i * 1.7) * 0.6 - 0.3);
        });
      }
      if (thr > 0.05) { arm(p, 1, 0.4 + 2.5 * thr, 0.2, 0.2); arm(p, 0, 0.2, 0.3, 0.3); }
      else { both(p, -0.15, 0.55, 1.9); p.head.rotation.y = Math.sin(t * 5) * 0.35; } // hands on hips, shaking the head
    },
    stomp: (p, u) => {
      const hat = p.hat;
      if (u < 0.5 || !hat) { arm(p, 1, 2.6, 0.5, 1.6); p.head.rotation.x = -0.1; hatHome(p); return; }
      if (hat.parent !== p.root) { p.root.add(hat); }
      const fall = smooth(0.5, 0.8, u);
      hat.position.set(0.14, 1.85 * (1 - fall) + 0.02 * fall, -0.32 * fall);
      hat.rotation.set(fall * 2.4, 0, fall * 0.5);
      const c = u > 0.8 ? (u - 0.8) % 0.62 : 0;
      const lift = u > 0.8 ? Math.max(0, Math.sin((c / 0.62) * Math.PI)) : 0;
      p.legs[1].pivot.rotation.x = lift * 1.05; p.legs[1].joint.rotation.x = -lift * 1.2;
      p.root.position.y = lift * 0.05;
      if (u > 1.0) hat.scale.set(1.15, Math.max(0.3, 1 - (u - 1.0) * 0.4), 1.15);
      both(p, 0.2, 0.45 + lift * 0.2, 1.6); p.spine.rotation.x = -0.25; p.head.rotation.x = -0.4;
    },
  };

  let last = 0;
  return {
    group,
    x0, x1: x0 + (front.length - 1) * 0.78, xMid: x0 + (front.length - 1) * 0.39,
    /** Colour the rosettes once the result is known: who backed what decides how they react. */
    setResult(winColor: string, secondColor: string, loserColors: string[]) {
      let li = 0;
      for (const p of people) {
        const happy = p.role === "wild" || p.role === "wildHat" || p.role === "victim";
        const c = happy ? winColor : p.role === "clap" ? secondColor : loserColors[li++ % Math.max(1, loserColors.length)] ?? secondColor;
        p.rosette.color.set(c);
        p.rosette.emissive.set(c); p.rosette.emissiveIntensity = 0.25;
      }
    },
    update(mode: CrowdMode, t: number, sinceResult: number, dt: number) {
      for (const p of people) {
        reset(p);
        if (p.role !== "ticket" || mode !== "result" || sinceResult < 1.3) { p.ticket.visible = true; }
        if (mode !== "result") { p.thrown = false; hatHome(p); p.confetti.forEach((c) => { c.live = false; c.m.visible = false; }); }
        if (mode === "idle") {
          p.head.rotation.y = 0.35 + Math.sin(t * 0.4 + p.side0) * 0.15;
          p.spine.rotation.z = Math.sin(t * 0.7 + p.side0) * 0.03;
          arm(p, (p.side0 > 3 ? 1 : 0), 0.35, 0.05, 1.3); // drink or programme in hand
        } else if (mode === "cheer") {
          const u = t + p.side0;
          jump(p, u, 0.08, 2.2);
          arm(p, 1, 2.5 + Math.sin(u * 9) * 0.25, 0.3, 0.6); arm(p, 0, 0.6 + Math.sin(u * 7) * 0.3, 0.3, 1.2);
          p.head.rotation.y = 0.5;
        } else {
          const u = sinceResult - p.delay;
          if (u < 0) { both(p, 0.8, -0.3, 1.9); p.head.rotation.y = 0.25; continue; } // hands clasped, waiting
          act[p.role](p, u, t);
        }
      }
      // ticket confetti: thrown up, then fluttering down
      const d = Math.min(0.05, Math.max(0, t - last || dt));
      last = t;
      for (const p of people) for (const c of p.confetti) {
        if (!c.live) continue;
        c.v.y = Math.max(-0.7, c.v.y - 9.8 * d);
        c.m.position.addScaledVector(c.v, d);
        if (c.v.y < 0) { c.m.position.x += Math.sin(t * 6 + c.v.x * 9) * 0.006; c.v.x *= 0.96; c.v.z *= 0.96; }
        c.m.rotation.set(t * 5 + c.v.x * 3, t * 3, t * 4 + c.v.z);
        if (c.m.position.y < 0.03) { c.m.position.y = 0.03; c.v.set(0, 0, 0); c.m.rotation.set(-Math.PI / 2, 0, c.m.rotation.z); }
      }
      void victim;
    },
  };
}
