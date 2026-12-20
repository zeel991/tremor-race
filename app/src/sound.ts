// Tiny synthesized sound effects (no audio files). Muted until the user toggles sound on.
let ctx: AudioContext | null = null;
let enabled = false;
export const setSound = (on: boolean) => {
  enabled = on;
  if (on && !ctx) ctx = new AudioContext();
};
export const soundOn = () => enabled;

function tone(freq: number, dur: number, type: OscillatorType = "sine", gain = 0.15, when = 0) {
  if (!enabled || !ctx) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur);
}

function noise(dur: number, gain = 0.08) {
  if (!enabled || !ctx) return;
  const buf = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = ctx.createBufferSource();
  const f = ctx.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 900;
  const g = ctx.createGain();
  g.gain.value = gain;
  src.buffer = buf;
  src.connect(f).connect(g).connect(ctx.destination);
  src.start();
}

export const sfx = {
  gate: () => { noise(0.35, 0.2); tone(70, 0.3, "square", 0.08); },
  bell: () => { [0, 0.25, 0.5].forEach((w) => tone(1320, 0.35, "triangle", 0.2, w)); },
  leadChange: () => { tone(660, 0.12, "square", 0.06); tone(880, 0.15, "square", 0.06, 0.1); },
  roar: () => noise(1.6, 0.12),
  hoof: () => tone(120 + Math.random() * 40, 0.05, "sine", 0.05),
  win: () => { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, "triangle", 0.15, i * 0.12)); },
  bet: () => tone(988, 0.08, "sine", 0.1),
};
