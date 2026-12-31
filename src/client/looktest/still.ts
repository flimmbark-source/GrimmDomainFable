/**
 * The alchemist's set, drawn live: burner, round flask, stirring rod, copper
 * coil and the bottle it fills. What goes into the glass decides how it burns,
 * smokes, foams and glows.
 */
import { BREW, LADDER, timesOf, usesFor, type Brew, type Hit } from './brew.ts';
import { BOTTLE, HERBS, POTIONS, type HerbKind, type Potion } from './potions.ts';

type RGB = [number, number, number];
const rgb = (hex: string): RGB => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const css = (c: RGB, a = 1, k = 1) => `rgba(${c.map((v) => Math.round(Math.min(255, v * k))).join()},${a})`;
const mix = (a: RGB, b: RGB, t: number): RGB => a.map((v, i) => v + (b[i]! - v) * t) as RGB;
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t: number) => { const u = clamp(t); return u * u * (3 - 2 * u); };

const WATER: RGB = [70, 120, 135], OUT = '#120c08';
/** The scene is drawn in a box this big, then scaled to fit. */
const W = 320, H = 300;
const F = { x: 160, y: 168, r: 47, neck: 13, lip: 92 }, SET = { x: 268, y: 222 };
const LIP = F.lip, TABLE = 266;

interface Puff { kind: 'bubble' | 'smoke' | 'spark' | 'drop' | 'foam' | 'mote'; x: number; y: number; vx: number; vy: number; age: number; life: number; size: number; c: RGB }
export interface Look { keys: string[]; stir: string; bottle: string; push: string; reduced: boolean }

const art = new Map<HerbKind, HTMLImageElement>();
for (const h of Object.keys(HERBS) as HerbKind[]) {
  const img = new Image();
  img.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 48 48">${HERBS[h].art}</svg>`)}`;
  art.set(h, img);
}
const bottles = new Map(Object.entries(BOTTLE).map(([k, d]) => [k, new Path2D(d)]));
const signs = new Map<string, HTMLImageElement>();
for (const p of Object.values(POTIONS)) {
  const img = new Image();
  img.src = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 48 48"><g fill="#1a100c" stroke="#1a100c" stroke-linecap="round" stroke-linejoin="round" stroke-width="1">${p.sign}</g></svg>`)}`;
  signs.set(p.id, img);
}

export function createStill(canvas: HTMLCanvasElement) {
  const pen = canvas.getContext('2d')!;
  const puffs: Puff[] = [];
  // The surface of the liquid is a row of springs.
  const N = 25, wave = new Float32Array(N), speed = new Float32Array(N);
  let t = 0, colour: RGB = [...WATER], heat = 0.15, swirl = 0, angle = 0, jolt = 0, flare = 0, filled = 0, splash: { hit: Hit; t: number; x: number } | null = null, glow = 0, spill = 0;
  let last: Brew | null = null, seen = 0;
  const flask = new Path2D();
  flask.moveTo(F.x - F.neck - 3, LIP);
  flask.lineTo(F.x + F.neck + 3, LIP);
  flask.lineTo(F.x + F.neck, LIP + 6);
  flask.lineTo(F.x + F.neck, F.y - Math.sqrt(F.r ** 2 - F.neck ** 2));
  flask.arc(F.x, F.y, F.r, -Math.acos(F.neck / F.r), Math.PI + Math.acos(F.neck / F.r));
  flask.lineTo(F.x - F.neck, LIP + 6);
  flask.closePath();

  const emit = (kind: Puff['kind'], x: number, y: number, vx: number, vy: number, life: number, size: number, c: RGB) => { if (puffs.length < 260) puffs.push({ kind, x, y, vx, vy, age: 0, life, size, c }); };
  const R = (a: number, b: number) => a + Math.random() * (b - a);
  const poke = (at: number, force: number) => { const i = Math.round(clamp(at) * (N - 1)); speed[i]! += force; if (i) speed[i - 1]! += force * 0.6; if (i < N - 1) speed[i + 1]! += force * 0.6; };

  function step(dt: number, brew: Brew | null, omega: number, look: Look): void {
    t += dt;
    const stirring = brew?.phase === 'stir', beating = brew?.phase === 'beat' || brew?.phase === 'choose', done = brew?.phase === 'done';
    const inside: HerbKind[] = !brew ? [] : brew.phase === 'add' ? brew.herbs.slice(0, brew.part) : [...brew.herbs];
    const final = brew ? rgb(brew.potion.hex) : WATER, first = inside.length ? rgb(HERBS[inside[0]!].hex) : WATER;
    let want: RGB = !inside.length ? WATER : inside.length === 1 ? mix(WATER, first, 0.92) : mix(mix(first, rgb(HERBS[inside[1]!].hex), 0.5), final, beating || done ? 1 : brew!.fill * 0.8);
    if (done && brew.grade === 'D') want = [74, 66, 48];
    colour = mix(colour, want, 1 - Math.exp(-3.4 * dt));
    const strength = brew ? (stirring ? 0.35 + brew.needle * 0.8 : beating ? 0.6 + brew.round * 0.3 : done ? 0.3 : 0.4) : 0.16;
    heat += (strength + flare * 0.7 - heat) * Math.min(1, dt * 5);
    flare = Math.max(0, flare - dt * 2.2);
    jolt = Math.max(0, jolt - dt * 4);
    glow = Math.max(0, glow - dt * 0.7);
    swirl += (clamp(omega / BREW.fast, -1.2, 1.2) - swirl) * Math.min(1, dt * 7);
    angle += omega * dt;
    filled += ((done ? 0.3 + brew.level * 0.175 : beating ? brew!.level * 0.2 : brew ? 0 : filled) - filled) * Math.min(1, dt * 3);
    if (splash && (splash.t += dt) > 0.7) splash = null;

    // Liquid surface.
    for (let i = 0; i < N; i += 1) {
      const l = wave[Math.max(0, i - 1)]!, r = wave[Math.min(N - 1, i + 1)]!;
      speed[i]! += ((l + r - 2 * wave[i]!) * 190 - wave[i]! * 55 - speed[i]! * 3.4) * dt;
    }
    for (let i = 0; i < N; i += 1) wave[i] = clamp(wave[i]! + speed[i]! * dt, -16, 16);
    if (heat > 0.4 && Math.random() < dt * heat * 22) poke(Math.random(), R(-26, 26) * heat);

    // What each herb does in the glass.
    const top = F.y - 14, has = (h: HerbKind) => inside.filter((x) => x === h).length;
    const often = (rate: number) => Math.random() < rate * dt;
    if (often(6 + heat * 34 + has('root') * 6)) emit('bubble', F.x + R(-30, 30), F.y + R(16, 38), R(-4, 4), -R(34, 70) * (has('root') ? 0.6 : 1), 1.6, R(1.2, 3.2) + has('root') * R(0, 4), mix(colour, [255, 255, 255], 0.55));
    if (often(has('bog') * 26 * (0.4 + heat))) emit('smoke', F.x + R(-7, 7), LIP + 2, R(-16, 16), -R(16, 34), 2.1, R(8, 13), mix([96, 104, 150], colour, 0.25));
    if (often((inside.length ? 5 : 1.5) * (0.3 + heat))) emit('smoke', F.x + R(-5, 5), LIP, R(-6, 6), -R(20, 38), 1.5, R(4, 8), mix([170, 180, 185], colour, 0.35));
    if (often(has('ember') * 20 * (0.2 + heat + flare * 2))) emit('spark', F.x + R(-6, 6), LIP + 4, R(-55, 55), -R(70, 170), 0.8, R(1.2, 2.4), [255, R(130, 220), 60]);
    if (often(has('moss') * 13)) emit('mote', F.x + R(-22, 22), R(LIP - 10, F.y - 20), R(-7, 7), -R(8, 22), 1.8, R(1.5, 3), [150, 255, 205]);
    if (often(has('moss') * 18 * (0.4 + heat))) emit('foam', F.x + R(-26, 26), top + R(-4, 3), R(-5, 5), -R(0, 4), 1.3, R(3, 7), mix(colour, [240, 255, 248], 0.75));
    if (stirring && brew.needle > brew.zone + brew.half * 1.3 && often(30)) emit('smoke', F.x + R(-8, 8), LIP, R(-24, 24), -R(30, 60), 1.4, R(9, 15), [44, 38, 40]); // boiling over
    if (stirring && Math.abs(swirl) > 0.2 && often(20)) poke(Math.random(), R(-20, 20) * Math.abs(swirl));
    if (brew?.phase === 'choose') { // straining at the glass, waiting for a decision
      jolt = Math.max(jolt, 0.16 + brew.round * 0.16 + (brew.t / BREW.choose) * 0.25);
      if (often(26 + brew.round * 20)) emit('spark', F.x + R(-6, 6), LIP + 2, R(-40, 40), -R(80, 190), 0.6, R(1.2, 2.6), mix(final, [255, 230, 160], 0.5));
      if (often(12)) poke(Math.random(), R(-50, 50));
    }
    if ((beating || (done && brew.t < 0.8)) && often(12)) emit('drop', SET.x, SET.y - 34, 0, 20, 0.35, 2.6, colour);

    if (brew !== last) { last = brew; seen = 0; }
    const news = brew?.events.slice(seen) ?? [];
    seen += news.length;
    for (const e of news) {
      if (e === 'plop') { for (let i = 0; i < 9; i += 1) emit('drop', F.x + R(-8, 8), top, R(-50, 50), -R(60, 150), 0.7, R(1.6, 3.4), rgb(HERBS[brew!.herbs[brew!.part]!].hex)); poke(0.5, 150); flare = brew!.herb === 'ember' ? 1 : 0.3; jolt = 0.5; }
      if (e === 'flare') { flare = 1; jolt = 0.6; for (let i = 0; i < 12; i += 1) emit('spark', F.x + R(-7, 7), LIP + 2, R(-80, 80), -R(110, 230), 0.8, R(1.4, 3), [255, R(120, 220), 50]); }
      if (e === 'catch' || e === 'push') { flare = 1.4; jolt = 0.8; glow = 1; poke(0.5, 160); for (let i = 0; i < 26; i += 1) { const a = R(3.3, 6.1), v = R(90, 260); emit('spark', F.x, LIP, Math.cos(a) * v, Math.sin(a) * v, 0.8, R(1.4, 3.2), mix(final, [255, 230, 150], 0.5)); } }
      if (e === 'climb') { glow = 1.4; for (let i = 0; i < 22; i += 1) { const a = R(0, 6.28); emit('mote', F.x + Math.cos(a) * F.r, F.y + Math.sin(a) * F.r, Math.cos(a) * 50, Math.sin(a) * 50 - 20, 0.9, R(2, 4), mix(final, [255, 255, 255], 0.5)); } }
      if (e === 'saved') { splash = { hit: 'good', t: 0, x: 1 }; glow = 0.7; jolt = 0.6; }
      if (e === 'boil') { jolt = 2; flare = 1.5; for (let i = 0; i < 46; i += 1) emit(i % 3 ? 'drop' : 'smoke', F.x + R(-9, 9), LIP + R(0, 8), R(-130, 130), -R(60, 230), R(0.9, 2), i % 3 ? R(2, 5) : R(12, 24), i % 3 ? colour : [44, 38, 40]); }
      if (e === 'turn') { jolt = 0.7; for (let i = 0; i < 12; i += 1) emit('smoke', F.x + R(-8, 8), LIP, R(-45, 45), -R(10, 45), 1.8, R(10, 17), [98, 108, 160]); }
      if (e === 'perfect' || e === 'good' || e === 'miss') {
        splash = { hit: e, t: 0, x: 0 };
        poke(0.5, e === 'miss' ? -60 : 110);
        jolt = e === 'miss' ? 1 : 0.35;
        const c: RGB = e === 'miss' ? [50, 44, 44] : mix(final, [255, 255, 255], e === 'perfect' ? 0.5 : 0.15);
        for (let i = 0; i < (e === 'perfect' ? 18 : 8); i += 1) { const a = R(0, 6.28), v = R(50, 150); emit(e === 'miss' ? 'smoke' : 'spark', F.x + Math.cos(a) * F.r * 0.9, F.y + Math.sin(a) * F.r * 0.9, Math.cos(a) * v * (e === 'miss' ? 0.3 : 1), Math.sin(a) * v * (e === 'miss' ? 0.3 : 1), e === 'miss' ? 1.1 : 0.55, e === 'miss' ? R(8, 14) : R(1.5, 3), c); }
        if (e === 'perfect') glow = 0.8;
      }
      if (e === 'graded') {
        const g = brew!.grade;
        if (g === 'D') { jolt = 1.4; for (let i = 0; i < 26; i += 1) emit('smoke', F.x + R(-9, 9), LIP, R(-70, 70), -R(20, 110), 2.2, R(12, 24), [40, 35, 34]); }
        else { glow = g === 'S' ? 2 : 1; for (let i = 0; i < (g === 'S' ? 60 : g === 'A' ? 30 : 12); i += 1) { const a = R(0, 6.28), v = R(40, g === 'S' ? 260 : 150); emit('spark', SET.x, SET.y, Math.cos(a) * v, Math.sin(a) * v - 60, R(0.6, 1.3), R(1.5, 3.4), g === 'S' ? [255, R(200, 245), 130] : mix(final, [255, 255, 255], 0.4)); } }
      }
    }
    if (look.reduced) jolt = 0;
    for (let i = puffs.length - 1; i >= 0; i -= 1) {
      const p = puffs[i]!;
      p.age += dt;
      if (p.kind === 'spark' || p.kind === 'drop') p.vy += 260 * dt;
      if (p.kind === 'smoke') { p.vx *= Math.exp(-0.9 * dt); p.vx += Math.sin(t * 2 + p.size) * 8 * dt; }
      p.x += (p.vx + (p.kind === 'bubble' ? swirl * 60 * Math.sin(p.age * 6 + p.size) : 0)) * dt;
      p.y += p.vy * dt;
      if (p.kind === 'bubble') {
        const k = Math.hypot(p.x - F.x, p.y - F.y);
        if (k > F.r - 5) p.x += (F.x - p.x) * dt * 6;
        if (p.y < top + 2) { poke((p.x - F.x + F.r) / (2 * F.r), 14 * p.size * 0.5); p.age = p.life; }
      }
      if (p.age >= p.life) puffs.splice(i, 1);
    }
  }

  // ---- Drawing -------------------------------------------------------------------------------
  const line = (w: number, c: string) => { pen.lineWidth = w; pen.strokeStyle = c; pen.stroke(); };
  function fire(x: number, y: number, size: number, tint: RGB): void {
    pen.globalCompositeOperation = 'lighter';
    for (const [k, c, a] of [[1, [255, 96, 20], 0.75], [0.66, [255, 180, 50], 0.85], [0.34, [255, 245, 190], 0.95]] as const) {
      const w = 11 * k * (0.75 + size * 0.5), h = 46 * k * size;
      pen.beginPath();
      pen.moveTo(x - w, y);
      const s1 = Math.sin(t * 13 + k * 5) * 4 * size, s2 = Math.sin(t * 19 + k * 3) * 3;
      pen.bezierCurveTo(x - w * 1.3, y - h * 0.45, x - w * 0.3 + s1, y - h * 0.6, x + s1 + s2, y - h);
      pen.bezierCurveTo(x + w * 0.5 + s1, y - h * 0.55, x + w * 1.3, y - h * 0.4, x + w, y);
      pen.quadraticCurveTo(x, y + 6, x - w, y);
      pen.fillStyle = css(mix(c as unknown as RGB, tint, k > 0.5 ? 0.22 : 0), a);
      pen.fill();
    }
    pen.globalCompositeOperation = 'source-over';
  }
  function haze(x: number, y: number, r: number, c: RGB, a: number, add = false): void {
    const g = pen.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, css(c, a));
    g.addColorStop(1, css(c, 0));
    pen.globalCompositeOperation = add ? 'lighter' : 'source-over';
    pen.fillStyle = g;
    pen.fillRect(x - r, y - r, r * 2, r * 2);
    pen.globalCompositeOperation = 'source-over';
  }
  const drawPuffs = (...kinds: Puff['kind'][]) => {
    for (const p of puffs) {
      if (!kinds.includes(p.kind)) continue;
      const u = p.age / p.life;
      if (p.kind === 'smoke') haze(p.x, p.y, p.size * (0.8 + u * 2), p.c, 0.5 * (1 - u) * Math.min(1, u * 8));
      else if (p.kind === 'spark') { pen.beginPath(); pen.moveTo(p.x, p.y); pen.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035); pen.lineCap = 'round'; line(p.size * (1 - u), css(p.c, 1 - u * u)); }
      else if (p.kind === 'mote') haze(p.x, p.y, p.size * 2.6, p.c, 0.9 * Math.sin(u * 3.14), true);
      else {
        pen.beginPath();
        pen.arc(p.x, p.y, p.size * (p.kind === 'foam' ? 1 - u * 0.5 : 1), 0, 7);
        pen.fillStyle = css(p.c, p.kind === 'bubble' ? 0.4 : p.kind === 'foam' ? 0.75 * (1 - u) : 0.95);
        pen.fill();
        if (p.kind === 'bubble') line(0.8, 'rgba(255,255,255,.55)');
      }
    }
  };
  function liquid(): void {
    pen.save();
    pen.clip(flask);
    const level = F.y - 14, dip = Math.abs(swirl) * 13;
    const x = (i: number) => F.x - F.r + (i / (N - 1)) * F.r * 2, y = (i: number) => level + wave[i]! + dip * (1 - ((i / (N - 1)) * 2 - 1) ** 2) - dip * 0.4 + Math.sin(angle + i * 0.25) * Math.abs(swirl) * 2.4;
    pen.beginPath();
    pen.moveTo(x(0), y(0));
    for (let i = 1; i < N; i += 1) pen.lineTo(x(i), y(i));
    pen.lineTo(F.x + F.r, F.y + F.r);
    pen.lineTo(F.x - F.r, F.y + F.r);
    pen.closePath();
    const g = pen.createLinearGradient(0, level - 8, 0, F.y + F.r);
    g.addColorStop(0, css(colour, 0.95, 1.12));
    g.addColorStop(0.45, css(colour, 0.95, 0.8));
    g.addColorStop(1, css(mix(colour, [255, 150, 60], heat * 0.35), 0.98, 0.55 + heat * 0.4));
    pen.fillStyle = g;
    pen.fill();
    // Ribbons drawn round by the stirring.
    if (Math.abs(swirl) > 0.05) for (let k = 0; k < 4; k += 1) {
      const r = 36 - k * 7, a = angle * (0.8 + k * 0.14) + k * 1.7;
      pen.beginPath();
      pen.ellipse(F.x, level + 12 + k * 7, r, r * 0.3, 0, a, a + 2.3);
      line(2.6 - k * 0.3, css(mix(colour, [255, 255, 255], 0.65), Math.min(0.75, Math.abs(swirl) * 0.9)));
    }
    drawPuffs('bubble');
    pen.beginPath();
    pen.moveTo(x(0), y(0));
    for (let i = 1; i < N; i += 1) pen.lineTo(x(i), y(i));
    line(2.4, css(mix(colour, [255, 255, 255], 0.6), 0.9));
    drawPuffs('foam');
    haze(F.x, F.y + 10, F.r * 1.1, colour, 0.13 + glow * 0.3, true);
    pen.restore();
  }
  function rod(brew: Brew | null): void {
    const a = angle, out = brew?.phase === 'stir' ? 1 : 0.3, bx = F.x + Math.cos(a) * 25 * out, by = F.y + 14 + Math.sin(a) * 8 * out, tx = F.x + Math.cos(a) * -8 * out + 4, ty = 42 + Math.sin(a) * 2;
    pen.beginPath();
    pen.moveTo(tx, ty);
    pen.lineTo(bx, by);
    pen.lineCap = 'round';
    line(7, OUT);
    line(4.2, '#c9dde2');
    line(1.4, '#ffffff');
    pen.beginPath();
    pen.arc(tx, ty, 5.5, 0, 7);
    pen.fillStyle = '#d8a24a';
    pen.fill();
    line(2, OUT);
  }
  function copper(path: () => void, w = 6): void {
    pen.lineCap = pen.lineJoin = 'round';
    pen.beginPath(); path(); line(w + 4, OUT);
    pen.beginPath(); path(); line(w, '#a85a2c');
    pen.beginPath(); path(); line(w * 0.35, '#f0b070');
  }
  function stand(): void {
    // Table, burner, iron tripod.
    const g = pen.createLinearGradient(0, TABLE, 0, H);
    g.addColorStop(0, '#6b4a2e');
    g.addColorStop(1, '#2c1b10');
    pen.fillStyle = g;
    pen.fillRect(-W, TABLE, W * 3, H - TABLE);
    pen.fillStyle = '#8a6240';
    pen.fillRect(-W, TABLE, W * 3, 2.5);
    for (const [x, w] of [[20, 60], [120, 90], [235, 50]] as const) { pen.beginPath(); pen.moveTo(x, TABLE + 14); pen.quadraticCurveTo(x + w / 2, TABLE + 10, x + w, TABLE + 15); line(1.2, 'rgba(20,10,5,.5)'); }
    haze(F.x, TABLE + 4, 110, [255, 140, 50], 0.35 * heat + 0.12, true);
    pen.lineCap = 'round';
    for (const k of [-1, 1]) { pen.beginPath(); pen.moveTo(F.x + k * 37, F.y + 34); pen.lineTo(F.x + k * 52, TABLE + 6); line(8, OUT); line(4.5, '#59616c'); line(1.4, '#a5afba'); }
    pen.beginPath();
    pen.moveTo(F.x - 17, TABLE + 9);
    pen.quadraticCurveTo(F.x - 21, TABLE - 9, F.x - 7, TABLE - 13);
    pen.lineTo(F.x + 7, TABLE - 13);
    pen.quadraticCurveTo(F.x + 21, TABLE - 9, F.x + 17, TABLE + 9);
    pen.closePath();
    const b = pen.createLinearGradient(F.x - 18, 0, F.x + 18, 0);
    b.addColorStop(0, '#6d4a1c'); b.addColorStop(0.4, '#f0c060'); b.addColorStop(1, '#7d5520');
    pen.fillStyle = b;
    pen.fill();
    line(2.5, OUT);
    fire(F.x, TABLE - 13, 0.45 + heat * 0.75, colour);
  }
  function glass(): void {
    pen.beginPath();
    pen.ellipse(F.x, F.y + 38, 39, 7, 0, 0, Math.PI);
    line(8, OUT); line(4.5, '#59616c');
    pen.fillStyle = 'rgba(190,225,235,.09)';
    pen.fill(flask);
    pen.lineWidth = 6;
    pen.strokeStyle = OUT;
    pen.stroke(flask);
    pen.lineWidth = 2.6;
    pen.strokeStyle = '#b9d6de';
    pen.stroke(flask);
    // Painted highlights.
    pen.beginPath(); pen.arc(F.x, F.y, F.r - 8, 3.5, 4.35); line(5, 'rgba(255,255,255,.55)');
    pen.beginPath(); pen.arc(F.x, F.y, F.r - 7, 0.5, 1.0); line(3, 'rgba(255,255,255,.25)');
    pen.beginPath(); pen.moveTo(F.x - 7, LIP + 10); pen.lineTo(F.x - 7, LIP + 25); line(3, 'rgba(255,255,255,.45)');
  }
  function bottle(potion: Potion | null, known: boolean, shine: number): void {
    const path = potion && bottles.get(potion.slot)!;
    pen.beginPath(); pen.ellipse(SET.x, TABLE + 4, 27, 5, 0, 0, 7); pen.fillStyle = 'rgba(0,0,0,.4)'; pen.fill();
    if (!path) return;
    const scale = 1.32 + shine * 0.14;
    if (shine > 0) haze(SET.x, SET.y + 12, 62, rgb(potion.hex), 0.6 * shine, true);
    pen.save();
    pen.translate(SET.x - 24 * scale, SET.y + 14 - 26 * scale);
    pen.scale(scale, scale);
    pen.fillStyle = 'rgba(180,215,225,.14)';
    pen.fill(path);
    pen.save();
    pen.clip(path);
    const level = 46 - filled * 33;
    pen.fillStyle = css(mix(rgb(potion.hex), colour, 0.2), 0.95);
    pen.beginPath();
    pen.moveTo(0, level);
    for (let x = 0; x <= 48; x += 6) pen.lineTo(x, level + Math.sin(t * 6 + x * 0.3) * 0.9);
    pen.lineTo(48, 48); pen.lineTo(0, 48);
    pen.fill();
    pen.restore();
    pen.lineWidth = 3.4; pen.strokeStyle = OUT; pen.stroke(path);
    pen.lineWidth = 1.4; pen.strokeStyle = '#cfe6ec'; pen.stroke(path);
    pen.globalAlpha = known ? 0.25 + filled * 0.75 : 0;
    pen.drawImage(signs.get(potion.id)!, 0, 0, 48, 48);
    pen.globalAlpha = 1;
    if (!known) { pen.font = 'bold 21px Georgia, serif'; pen.textAlign = 'center'; pen.fillStyle = '#e8d3a2'; pen.fillText('?', 24, 37); }
    pen.restore();
  }
  function text(s: string, x: number, y: number, size: number, c: string, a = 1): void {
    pen.globalAlpha = a;
    pen.font = `bold ${size}px Georgia, serif`;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    pen.lineJoin = 'round';
    pen.lineWidth = size * 0.24;
    pen.strokeStyle = OUT;
    pen.strokeText(s, x, y);
    pen.fillStyle = c;
    pen.fillText(s, x, y);
    pen.globalAlpha = 1;
    pen.textBaseline = 'alphabetic';
  }
  /** Speed dial around the glass: keep the needle in the lit part. */
  function dial(brew: Brew, look: Look): void {
    const from = Math.PI * 0.86, span = Math.PI * 1.28, r = F.r + 21, at = (v: number) => from + clamp(v) * span, good = Math.abs(brew.needle - brew.zone) < brew.half;
    pen.lineCap = 'butt';
    pen.beginPath(); pen.arc(F.x, F.y, r, from - 0.03, from + span + 0.03); line(17, OUT); line(12, '#3a2a1e');
    pen.beginPath(); pen.arc(F.x, F.y, r, at(brew.zone - brew.half), at(brew.zone + brew.half)); line(12, good ? '#8ff56a' : '#3f8f4a');
    pen.beginPath(); pen.arc(F.x, F.y, r, at(brew.zone - brew.half * 0.5), at(brew.zone + brew.half * 0.5)); line(12, good ? '#e2ffb0' : '#6cc06a');
    const a = at(brew.needle);
    pen.save();
    pen.translate(F.x + Math.cos(a) * r, F.y + Math.sin(a) * r);
    pen.rotate(a);
    pen.beginPath(); pen.moveTo(-13, 0); pen.lineTo(12, -6); pen.lineTo(12, 6); pen.closePath();
    pen.fillStyle = good ? '#fff7d0' : '#ff8a5a';
    pen.fill();
    line(2.5, OUT);
    pen.restore();
    // How near it is to catching.
    pen.beginPath(); pen.arc(F.x, F.y, r + 14, from, from + span); line(8, OUT); line(4.5, '#3a2a1e');
    pen.beginPath(); pen.arc(F.x, F.y, r + 14, from, from + span * Math.max(0.001, brew.fill)); line(4.5, brew.steady ? '#ffe08a' : '#ff9a4a');
    // Which way to turn.
    const pulse = 0.65 + 0.35 * Math.sin(t * 9), d = brew.dir, b0 = t * 4 * d;
    pen.lineCap = 'round';
    for (const k of [0, Math.PI]) {
      const s = b0 + k, e = s + d * 1.7;
      pen.beginPath(); pen.arc(62, 60, 24, s, e, d < 0); line(9, OUT); line(5, `rgba(255,224,138,${pulse})`);
      pen.save(); pen.translate(62 + Math.cos(e) * 24, 60 + Math.sin(e) * 24); pen.rotate(e + (d > 0 ? Math.PI / 2 : -Math.PI / 2));
      pen.beginPath(); pen.moveTo(12, 0); pen.lineTo(-3, -9); pen.lineTo(-3, 9); pen.closePath(); pen.fillStyle = '#ffe08a'; pen.fill(); line(2.5, OUT);
      pen.restore();
    }
    text(look.stir, 62, 61, 15, '#fff1cf');
  }
  const KEY = ['#8ff06a', '#ff6a5a', '#6ab4ff', '#ffd84a'];
  function rings(brew: Brew, look: Look): void {
    const rim = F.r + 3;
    pen.beginPath(); pen.arc(F.x, F.y, rim, 0, 7); line(5, 'rgba(255,241,200,.9)');
    const next = brew.next;
    [...brew.beats].reverse().forEach((b) => {
      const until = b.at - brew.t;
      if (b.hit || until > 0.8 || until < -brew.room) return;
      const near = b === next, r = rim + Math.max(-3, until) * 125;
      if (r < 6) return;
      pen.beginPath(); pen.arc(F.x, F.y, r, 0, 7);
      pen.globalAlpha = near ? 1 : 0.45;
      line(near ? 8 : 5, OUT); line(near ? 5 : 3, KEY[b.key]!);
      pen.globalAlpha = 1;
    });
    if (next && next.at - brew.t < 0.8) {
      const beat = clamp(1 - Math.abs(next.at - brew.t) / 0.12);
      pen.beginPath(); pen.arc(F.x, F.y, 23 + beat * 5, 0, 7);
      pen.fillStyle = '#1b120c'; pen.fill(); line(5, OUT); line(3.4, KEY[next.key]!);
      text(look.keys[next.key]!, F.x, F.y + 1, look.keys[next.key]!.length > 1 ? 17 : 27, KEY[next.key]!);
    }
    // Tally of beats so far.
    brew.beats.forEach((b, i) => {
      const x = F.x + (i - (brew.beats.length - 1) / 2) * 17;
      pen.beginPath(); pen.arc(x, 22, 6, 0, 7);
      pen.fillStyle = b.hit === 'perfect' ? '#ffe08a' : b.hit === 'good' ? '#7fd88a' : b.hit === 'miss' ? '#7a2a22' : '#2a1e15';
      pen.fill(); line(2.5, OUT);
    });
  }
  /** The grades, and where this brew stands. */
  function ladder(brew: Brew): void {
    const x = 292;
    LADDER.slice(1).forEach((l, i) => {
      const y = 132 - i * 34, on = brew.level === i + 1, past = brew.level > i + 1, tone = TONE[l.grade];
      pen.beginPath(); pen.arc(x, y, on ? 17 : 12, 0, 7);
      pen.fillStyle = on ? '#2a1c12' : '#17100b'; pen.fill(); line(5, OUT); line(on ? 3.4 : 2, on || past ? tone : '#5b4a30');
      text(l.grade, x, y + 1, on ? 21 : 14, on || past ? tone : '#8d7a5c');
    });
  }
  function choice(brew: Brew, look: Look): void {
    const left = 1 - brew.t / BREW.choose, next = LADDER[brew.level + 1]!, pulse = 1 + Math.sin(t * 10) * 0.03;
    pen.beginPath(); pen.arc(F.x, F.y, F.r + 12, -1.57, -1.57 + 6.283 * left); line(10, OUT); line(6, left < 0.35 ? '#ff6a4a' : '#ffe08a');
    text(brew.now, F.x, F.y + 2, 62, TONE[brew.now]);
    for (const [x, key, name, worth, c] of [[72, look.bottle, 'Bottle', `×${timesOf(brew.now)}`, '#8ff5d8'], [248, look.push, 'Push', `×${next.times}`, '#ff9a4a']] as const) {
      const w = 92 * pulse, h = 74 * pulse, y = 257, gamble = name === 'Push';
      pen.beginPath(); pen.roundRect(x - w / 2, y - h / 2, w, h, 9); pen.fillStyle = 'rgba(23,15,10,.94)'; pen.fill(); line(5, OUT); line(3, c);
      text(name, x, y - (gamble ? 22 : 13), 19, '#fff1cf');
      if (gamble) text('miss: ×1', x, y + 24, 13, '#ffa08c');
      text(worth, x + (key.length > 2 ? 23 : 15), y + (gamble ? 2 : 13), 18, c);
      text(key, x - 21, y + (gamble ? 2 : 13), key.length > 2 ? 13 : 19, '#ffe08a');
    }
  }
  const TONE = { S: '#ffe08a', A: '#8ff5d8', B: '#9df08a', C: '#e8d3a2', D: '#b0675a' } as const;
  function falling(brew: Brew): void {
    const u = clamp(brew.t / BREW.add), h = brew.herbs[brew.part]!, x = 46 + (F.x - 46) * ease(u), y = 150 - Math.sin(Math.min(1, u * 1.05) * Math.PI) * 105 - ease(u) * 50 + Math.max(0, u - 0.72) * 170;
    pen.save();
    pen.translate(x, y);
    pen.rotate(u * 5);
    const s = 40 * (1 - Math.max(0, u - 0.7) * 1.6);
    pen.drawImage(art.get(h)!, -s / 2, -s / 2, s, s);
    pen.restore();
  }
  function dishes(herbs: (HerbKind | undefined)[]): void {
    [[46, 158], [46, 230]].forEach(([x, y], i) => {
      pen.beginPath(); pen.moveTo(8, y! + 23); pen.lineTo(86, y! + 23); if (!i) { line(7, OUT); line(4, '#7a5634'); }
      pen.beginPath(); pen.moveTo(x! - 24, y! + 8); pen.quadraticCurveTo(x! - 18, y! + 22, x!, y! + 22); pen.quadraticCurveTo(x! + 18, y! + 22, x! + 24, y! + 8); pen.closePath();
      const h = herbs[i];
      if (h) pen.drawImage(art.get(h)!, x! - 20, y! - 24 + Math.sin(t * 2 + i) * 0.8, 40, 40);
      pen.fillStyle = '#8d5a3a'; pen.fill(); line(5, OUT); line(2.4, '#c98a58');
    });
  }
  return {
    /** `picked` is what lies in the dishes; `potion` what they would make. */
    draw(dt: number, brew: Brew | null, picked: (HerbKind | undefined)[], potion: Potion | null, known: boolean, omega: number, more: number, look: Look): void {
      const ratio = Math.min(2, devicePixelRatio), w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) { canvas.width = Math.round(w * ratio); canvas.height = Math.round(h * ratio); }
      if (!brew) filled *= Math.exp(-3 * dt);
      step(dt, brew, omega, look);
      const k = Math.min(w / W, h / H) * ratio;
      pen.setTransform(1, 0, 0, 1, 0, 0);
      const back = pen.createRadialGradient(canvas.width / 2, canvas.height * 0.62, 0, canvas.width / 2, canvas.height * 0.62, canvas.width * 0.7);
      back.addColorStop(0, css(mix([74, 46, 28], colour, 0.22)));
      back.addColorStop(1, '#110b08');
      pen.fillStyle = back;
      pen.fillRect(0, 0, canvas.width, canvas.height);
      const shakeX = Math.sin(t * 71) * jolt * 3, shakeY = Math.sin(t * 59 + 1) * jolt * 2;
      pen.setTransform(k, 0, 0, k, canvas.width / 2 - (W / 2) * k + shakeX * k, canvas.height - H * k + shakeY * k);
      stand();
      // Coil from the neck across to the bottle.
      copper(() => { pen.moveTo(F.x + F.neck, LIP + 14); pen.quadraticCurveTo(F.x + 45, LIP - 26, SET.x - 22, LIP + 6); pen.quadraticCurveTo(SET.x + 14, LIP + 22, SET.x + 14, LIP + 34); });
      for (let i = 0; i < 4; i += 1) copper(() => { const y = LIP + 36 + i * 13; pen.moveTo(SET.x + 14, y); pen.bezierCurveTo(SET.x + 16, y + 9, SET.x - 16, y - 1, SET.x - 14, y + 8); if (i < 3) pen.bezierCurveTo(SET.x - 12, y + 12, SET.x + 10, y + 6, SET.x + 14, y + 13); else pen.quadraticCurveTo(SET.x, y + 8, SET.x, y + 14); }, 4.6);
      dishes(brew ? (brew.phase === 'add' && brew.part === 0 ? [undefined, brew.herbs[1]] : []) : picked);
      const shine = brew?.phase === 'done' && brew.grade !== 'D' ? Math.min(1, brew.t * 4) : 0;
      bottle(brew?.potion ?? potion, known || shine > 0, shine);
      liquid();
      rod(brew);
      if (brew?.phase === 'add') falling(brew);
      glass();
      drawPuffs('smoke', 'mote', 'spark', 'drop');
      if (heat > 0.75 && brew?.herbs.includes('ember') && (flare > 0.1)) fire(F.x, LIP + 4, flare * 0.9, [255, 120, 30]);
      if (brew?.phase === 'stir') dial(brew, look);
      if (brew?.phase === 'beat') rings(brew, look);
      if (brew && !brew.quick && (brew.phase === 'beat' || brew.phase === 'choose')) ladder(brew);
      if (brew?.phase === 'choose') choice(brew, look);
      if (splash && brew?.phase === 'beat') text(splash.x ? 'Saved!' : splash.hit === 'perfect' ? 'Perfect' : splash.hit === 'good' ? 'Good' : 'Miss', F.x, 62 - splash.t * 14, splash.hit === 'perfect' ? 25 : 20, splash.hit === 'perfect' ? '#ffe08a' : splash.hit === 'good' ? '#9df08a' : '#ff6a4a', clamp(2.4 - splash.t * 3.4));
      if (brew?.phase === 'done' && brew.grade) {
        const u = clamp(brew.t / 0.2), pop = 1 + 1.6 * (1 - u) ** 2, tone = TONE[brew.grade];
        if (brew.boiled) text('Boiled over', F.x, 62, 22, '#ff8a6a');
        if (brew.grade === 'S') haze(F.x, F.y - 26, 130, [255, 210, 110], 0.5 + Math.sin(t * 8) * 0.12, true);
        text(brew.grade, F.x, F.y - 26, 104 * pop, tone, u);
        if (brew.t > 0.2) { text(`×${timesOf(brew.grade)}`, F.x, F.y + 42, 30, '#fff1cf'); text(`+${usesFor(brew.potion, brew.grade, more * brew.bonus)}`, SET.x, SET.y - 34, 27, '#8ff5d8'); }
      }
    },
  };
}
