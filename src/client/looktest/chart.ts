/** The corner map: what she has walked past, what she knows of, and who she can see. */
import type { createAmbush } from './ambush.ts';
import type { Walkabout } from './walkabout.ts';
import { CACHES, EDGE, GATE, HALF, SITES, roads } from './world.ts';

const SIDE = 336, K = SIDE / (HALF * 2 + 6), at = (v: number) => (v + HALF + 3) * K;
export function createChart(canvas: HTMLCanvasElement, hero: Walkabout, ambush: ReturnType<typeof createAmbush>, trunks: { x: number; z: number; s: number }[]) {
  canvas.width = canvas.height = SIDE;
  const pen = canvas.getContext('2d')!, layer = () => { const c = document.createElement('canvas'); c.width = c.height = SIDE; return c; };
  const land = layer(), seen = layer(), mixed = layer(), l = land.getContext('2d')!, v = seen.getContext('2d', { willReadFrequently: true })!, m = mixed.getContext('2d')!;
  l.fillStyle = '#1d3a30';
  l.fillRect(0, 0, SIDE, SIDE);
  l.lineCap = l.lineJoin = 'round';
  for (const [w, c] of [[9, '#3b2c1e'], [5.5, '#8a6a48']] as const) for (const r of roads) { l.beginPath(); r.forEach((p, i) => (i ? l.lineTo(at(p.x), at(p.z)) : l.moveTo(at(p.x), at(p.z)))); l.lineWidth = w; l.strokeStyle = c; l.stroke(); }
  for (const s of SITES) { l.beginPath(); l.arc(at(s.x), at(s.z), 8 * K, 0, 7); l.fillStyle = '#66583f'; l.fill(); }
  for (const t of trunks) if (Math.abs(t.x) < EDGE && Math.abs(t.z) < EDGE) { l.beginPath(); l.arc(at(t.x), at(t.z), 2 * t.s * K, 0, 7); l.fillStyle = (Math.round(t.x * 7) & 1) ? '#0f241d' : '#142d24'; l.fill(); }
  function flower(x: number, y: number, r: number, on: boolean): void {
    pen.fillStyle = on ? '#dff2ff' : 'rgba(223,242,255,.25)';
    pen.strokeStyle = '#0b1420';
    pen.lineWidth = 2;
    for (let i = 0; i < 5; i += 1) { pen.beginPath(); pen.ellipse(x + Math.cos(i * 1.257 - 1.57) * r * 0.62, y + Math.sin(i * 1.257 - 1.57) * r * 0.62, r * 0.62, r * 0.42, i * 1.257 - 1.57, 0, 7); pen.stroke(); pen.fill(); }
    pen.beginPath(); pen.arc(x, y, r * 0.3, 0, 7); pen.fillStyle = '#ffe08a'; pen.fill();
  }
  let wait = 0, t = 0;
  return {
    forget(): void { v.clearRect(0, 0, SIDE, SIDE); wait = 0; },
    draw(dt: number): void {
      t += dt;
      wait -= dt;
      if (wait > 0) return;
      wait = 0.1;
      const p = hero.position, s = ambush.state, x = at(p.x), y = at(p.z), g = v.createRadialGradient(x, y, 5 * K, x, y, 15 * K);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      v.fillStyle = g;
      v.fillRect(x - 15 * K, y - 15 * K, 30 * K, 30 * K);
      m.globalCompositeOperation = 'source-over';
      m.clearRect(0, 0, SIDE, SIDE);
      m.drawImage(seen, 0, 0);
      m.globalCompositeOperation = 'source-in';
      m.drawImage(land, 0, 0);
      pen.fillStyle = '#0a1512';
      pen.fillRect(0, 0, SIDE, SIDE);
      pen.globalAlpha = 0.16;
      pen.drawImage(land, 0, 0);
      pen.globalAlpha = 1;
      pen.drawImage(mixed, 0, 0);
      const shown = (qx: number, qz: number) => v.getImageData(Math.round(at(qx)), Math.round(at(qz)), 1, 1).data[3]! > 90;
      for (const c of CACHES) if (ambush.finds.some((f) => f.ready && f.x === c.x && f.z === c.z) && shown(c.x, c.z)) { pen.fillStyle = '#ffcf6a'; pen.strokeStyle = '#1a100a'; pen.lineWidth = 3; pen.beginPath(); pen.rect(at(c.x) - 7, at(c.z) - 5, 14, 11); pen.stroke(); pen.fill(); }
      for (const q of SITES) flower(at(q.x), at(q.z), 13, ambush.finds.some((f) => f.site === q.id && f.ready));
      // The gate: an arch, lit once there is something to carry through it.
      const gx = at(GATE.x), gz = at(GATE.z), lit = s.petals > 0;
      pen.beginPath(); pen.moveTo(gx - 9, gz + 9); pen.lineTo(gx - 9, gz - 2); pen.arc(gx, gz - 2, 9, Math.PI, 0); pen.lineTo(gx + 9, gz + 9);
      pen.lineWidth = 9; pen.strokeStyle = '#1a100a'; pen.stroke();
      pen.lineWidth = 5; pen.strokeStyle = lit ? (Math.sin(t * 6) > -0.3 ? '#ffe08a' : '#ff9a3a') : '#9a8a6a'; pen.stroke();
      for (const f of ambush.foes) {
        if (!f.live || f.act === 'dead' || Math.hypot(f.x - p.x, f.z - p.z) > (f.role === 'hunter' ? 22 : 14)) continue;
        pen.beginPath(); pen.arc(at(f.x), at(f.z), f.kind === 'brute' ? 6 : 4, 0, 7); pen.fillStyle = f.role === 'hunter' ? '#ff4a2c' : f.role === 'scout' ? '#ffd84a' : '#e08a4a'; pen.fill();
      }
      pen.save();
      pen.translate(x, y);
      pen.rotate(-hero.facing);
      pen.beginPath(); pen.moveTo(0, 11); pen.lineTo(-7, -7); pen.lineTo(0, -3); pen.lineTo(7, -7); pen.closePath();
      pen.lineWidth = 4; pen.strokeStyle = '#0a1512'; pen.stroke(); pen.fillStyle = '#a8ff7a'; pen.fill();
      pen.restore();
    },
  };
}
