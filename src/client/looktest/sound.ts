/** Synthesised stand-in sounds. Silent until the first click, as browsers require. */
let ctx: AudioContext | null = null, out: GainNode | null = null, muted = false;
export function wakeSound(): void {
  if (!ctx) {
    try { ctx = new AudioContext(); } catch { return; }
    out = ctx.createGain();
    out.gain.value = muted ? 0 : 0.5;
    out.connect(ctx.destination);
  }
  void ctx.resume();
}
export function toggleMute(): boolean {
  muted = !muted;
  if (out) out.gain.value = muted ? 0 : 0.5;
  return muted;
}
function note(type: OscillatorType, from: number, to: number, at: number, length: number, volume: number, cutoff = 4000): void {
  if (!ctx || !out) return;
  const t = ctx.currentTime + at, o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + length);
  f.type = 'lowpass';
  f.frequency.value = cutoff;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(volume, t + Math.min(0.07, length * 0.2));
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  o.connect(f).connect(g).connect(out);
  o.start(t);
  o.stop(t + length + 0.05);
}
function noise(length: number, volume: number, low: number, high: number): void {
  if (!ctx || !out) return;
  const n = Math.floor(ctx.sampleRate * length), buffer = ctx.createBuffer(1, n, ctx.sampleRate), d = buffer.getChannelData(0);
  for (let i = 0; i < n; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = buffer;
  f.type = 'bandpass';
  f.frequency.value = (low + high) / 2;
  f.Q.value = 0.8;
  g.gain.value = volume;
  s.connect(f).connect(g).connect(out);
  s.start();
}
export const sound = {
  notice: () => note('sawtooth', 210, 330, 0, 0.22, 0.12, 1200),
  horn: () => { for (const d of [0, 1.6, -1.4]) { note('sawtooth', 146 + d, 150 + d, 0, 0.45, 0.24, 900); note('sawtooth', 196 + d, 198 + d, 0.4, 1.3, 0.3, 1000); } },
  smash: () => { noise(0.28, 0.5, 2500, 6000); note('sine', 190, 60, 0, 0.2, 0.3); },
  hit: () => { noise(0.1, 0.35, 500, 1500); note('triangle', 170, 70, 0, 0.12, 0.25); },
  hurt: () => { note('square', 150, 60, 0, 0.18, 0.22, 700); noise(0.12, 0.3, 200, 700); },
  slam: () => { note('sine', 95, 32, 0, 0.45, 0.7); noise(0.3, 0.5, 80, 300); },
  die: () => note('sawtooth', 190, 55, 0, 0.4, 0.14, 800),
  drum: (strong: boolean) => { note('sine', strong ? 92 : 74, 40, 0, 0.26, strong ? 0.5 : 0.3); },
  throwBig: () => noise(0.22, 0.22, 500, 1600),
  dodge: () => noise(0.2, 0.26, 900, 2600),
  pick: () => { note('triangle', 520, 780, 0, 0.12, 0.16); note('triangle', 780, 1040, 0.08, 0.16, 0.14); },
  mote: (n: number) => note('sine', 640 + (n % 8) * 70, 720 + (n % 8) * 70, 0, 0.09, 0.06),
  drink: () => { for (const i of [0, 1, 2]) note('sine', 240 + i * 90, 340 + i * 90, i * 0.09, 0.1, 0.2); },
  level: () => { [392, 494, 587, 784].forEach((f, i) => note('triangle', f, f, i * 0.09, 0.5, 0.16)); },
  empty: () => note('square', 120, 100, 0, 0.08, 0.1, 500),
  swing: () => noise(0.12, 0.12, 700, 1500),
  clang: () => { note('square', 1180, 940, 0, 0.16, 0.12, 5000); note('triangle', 1730, 1500, 0, 0.22, 0.14, 6000); noise(0.05, 0.3, 3000, 6000); },
  growl: () => { note('sawtooth', 88, 128, 0, 0.42, 0.26, 620); note('sawtooth', 93, 136, 0, 0.42, 0.2, 620); },
  draw: () => note('triangle', 240, 420, 0, 0.5, 0.05, 1500),
  loose: () => { noise(0.14, 0.4, 1500, 4200); note('triangle', 330, 140, 0, 0.12, 0.26); },
  chant: () => { for (const f of [164, 208, 246]) note('sine', f, f * 1.12, 0, 1.2, 0.13); },
  marked: () => { note('sawtooth', 415, 104, 0, 0.8, 0.22, 1400); note('sine', 622, 156, 0.05, 0.8, 0.2); },
  smoke: () => { noise(0.7, 0.5, 200, 900); note('sine', 120, 50, 0, 0.4, 0.3); },
  thunder: () => { noise(0.12, 0.8, 2500, 7000); note('sawtooth', 70, 28, 0.03, 0.8, 0.5, 400); noise(0.6, 0.6, 60, 260); },
  tar: () => { note('sine', 180, 60, 0, 0.3, 0.35); noise(0.3, 0.25, 120, 500); },
  rush: () => { note('triangle', 300, 900, 0, 0.35, 0.18); noise(0.4, 0.2, 1500, 5000); },
  roar: () => { note('sawtooth', 70, 150, 0, 0.6, 0.4, 700); note('square', 74, 140, 0, 0.6, 0.18, 500); },
  punch: () => { note('sine', 150, 45, 0, 0.18, 0.6); noise(0.08, 0.5, 300, 1200); },
  tick: () => note('triangle', 880, 760, 0, 0.05, 0.09),
  plop: () => { note('sine', 520, 130, 0, 0.16, 0.35); noise(0.25, 0.2, 600, 2200); },
  bubble: () => { const f = 180 + Math.random() * 260; note('sine', f, f * 1.7, 0, 0.07, 0.09); },
  flare: () => noise(0.35, 0.4, 900, 3500),
  turn: () => { note('sine', 420, 160, 0, 0.3, 0.2); noise(0.4, 0.25, 300, 1000); },
  beat: (hit: 'perfect' | 'good' | 'miss', n: number) => {
    const f = [392, 440, 523, 587, 659][(n - 1) % 5]!;
    if (hit === 'miss') { note('square', 110, 70, 0, 0.2, 0.16, 500); return; }
    note('triangle', f, f, 0, 0.35, 0.22);
    if (hit === 'perfect') { note('sine', f * 2, f * 2, 0, 0.5, 0.16); note('sine', f * 3, f * 3, 0.03, 0.4, 0.07); }
  },
  grade: (g: 'S' | 'A' | 'B' | 'C' | 'D') => {
    if (g === 'D') { note('sawtooth', 160, 50, 0, 0.7, 0.2, 700); noise(0.6, 0.4, 100, 500); return; }
    const tune = { S: [523, 659, 784, 1047, 1319, 1568], A: [523, 659, 784, 1047], B: [523, 659, 784], C: [523, 587] }[g];
    tune.forEach((f, i) => note('triangle', f, f, i * 0.08, 0.6, 0.17));
  },
  found: () => { [523, 659, 784, 1047].forEach((f, i) => note('triangle', f, f, i * 0.08, 0.6, 0.15)); },
  climb: (level: number) => { [523, 659, 784].forEach((f, i) => note('triangle', f * (1 + (level - 2) * 0.26), f * (1 + (level - 2) * 0.26), i * 0.06, 0.35, 0.18)); },
  push: (round: number) => { note('sawtooth', 90 * round, 330 * round, 0, 0.5, 0.14, 1600); noise(0.5, 0.35, 400, 3000); },
  petal: () => { [392, 587, 784, 1175, 1568].forEach((f, i) => note('sine', f, f, i * 0.1, 1.4, 0.16)); },
  home: () => { [262, 330, 392, 523, 659, 784].forEach((f, i) => { note('triangle', f, f, i * 0.13, 1.5, 0.16); note('sine', f / 2, f / 2, i * 0.13, 1.5, 0.12); }); },
  safe: () => { note('triangle', 294, 294, 0, 0.7, 0.14); note('triangle', 440, 440, 0.22, 1.1, 0.14); },
};
